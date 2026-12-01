// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IStovia} from "./interfaces/IStovia.sol";
import {StoviaToken} from "./StoviaToken.sol";

/// @title Stovia: memecoin launchpad on Elysium where every token carries a sealed survival market.
/// @notice Flow: launchToken -> buy/sell on a virtual constant-product curve (TWAP of market cap
///         accrued on every trade) -> commitBet (sealed side, public stake) before the deadline ->
///         revealBet in the reveal window -> settle (TWAP vs target) -> claimWinnings / claimBond /
///         sweep. All funds are held by this contract; no operator custodies anything.
///
/// Solvency: address(this).balance always covers
///   treasuryAccrued + sum over markets of (realNative + creatorFeesAccrued + unclaimed bond
///   + unpaid stakes and bonus).
/// Every payout is bounded by an accounting field and every division rounds down (payouts) or
/// up (curve reserves), so rounding dust stays in the contract and never creates a deficit.
contract Stovia is IStovia, Ownable2Step, ReentrancyGuard {
    // ───────── constants ─────────
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;
    uint64 public constant REVEAL_WINDOW = 24 hours;
    uint64 public constant MIN_DURATION = 1 hours;
    uint64 public constant MAX_DURATION = 30 days;
    uint16 public constant MAX_FEE_BPS = 500;
    uint8 public constant SIDE_SURVIVE = 1;
    uint8 public constant SIDE_DIE = 2;

    uint256 private constant BPS_DENOM = 10_000;
    uint256 private constant MAX_VIRTUAL = 1e36; // keeps vN * vT far below 2^256
    uint256 private constant MAX_NAME_LEN = 32;
    uint256 private constant MAX_SYMBOL_LEN = 10;
    uint256 private constant MAX_URI_LEN = 200;

    uint8 private constant KIND_WINNINGS = 0;
    uint8 private constant KIND_REFUND = 1;
    uint8 private constant KIND_BOND = 2;
    uint8 private constant KIND_CREATOR_FEES = 3;
    uint8 private constant KIND_SWEEP = 4;
    uint8 private constant KIND_TREASURY = 5;

    // ───────── config ─────────
    uint16 public platformFeeBps = 10;
    uint16 public creatorFeeBps = 10;
    uint256 public initialVirtualNative = 30 ether;
    uint256 public initialVirtualTokens = 1_073_000_000e18;
    address public treasury;
    /// @notice Optional metadata: the address of the off-chain keeper. settle/poke/sweep are
    ///         permissionless, so this grants no privileges.
    address public keeper;
    uint256 public treasuryAccrued;

    // ───────── state ─────────
    mapping(address => Market) private _markets;
    mapping(address => mapping(address => Bet)) private _bets;
    address[] private _tokens;

    // ───────── errors ─────────
    error ZeroAddress();
    error ZeroAmount();
    error FeeTooHigh();
    error InvalidCurveParams();
    error InvalidName();
    error InvalidSymbol();
    error UriTooLong();
    error InvalidDuration();
    error TargetTooLow();
    error UnknownToken();
    error SlippageExceeded();
    error InsufficientLiquidity();
    error Unauthorized();
    error NothingToClaim();
    error MarketNotOpen();
    error BettingClosed();
    error InvalidCommitment();
    error AlreadyCommitted();
    error NoBet();
    error InvalidSide();
    error RevealNotStarted();
    error RevealWindowClosed();
    error RevealWindowOpen();
    error AlreadyRevealed();
    error CommitmentMismatch();
    error AlreadySettled();
    error NotSettled();
    error NotSurvived();
    error NotRevealed();
    error AlreadyClaimed();
    error LosingBet();
    error AlreadySwept();
    error TransferFailed();
    error RenounceDisabled();

    constructor(address treasury_) Ownable(msg.sender) {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasuryUpdated(treasury_);
        emit FeesUpdated(platformFeeBps, creatorFeeBps);
        emit CurveParamsUpdated(initialVirtualNative, initialVirtualTokens);
    }

    // ═════════════════════════════════ launch & trade ═════════════════════════════════

    /// @inheritdoc IStovia
    function launchToken(
        string calldata name,
        string calldata symbol,
        string calldata uri,
        uint256 targetMcap,
        uint64 duration
    ) external payable nonReentrant returns (address token) {
        uint256 nameLen = bytes(name).length;
        uint256 symbolLen = bytes(symbol).length;
        if (nameLen == 0 || nameLen > MAX_NAME_LEN) revert InvalidName();
        if (symbolLen == 0 || symbolLen > MAX_SYMBOL_LEN) revert InvalidSymbol();
        if (bytes(uri).length > MAX_URI_LEN) revert UriTooLong();
        if (msg.value == 0) revert ZeroAmount();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration();

        uint256 vN = initialVirtualNative;
        uint256 vT = initialVirtualTokens;
        uint256 startMcap = _mcap(vN, vT);
        if (targetMcap <= startMcap) revert TargetTooLow();

        uint256 fee = _bps(msg.value, platformFeeBps);
        uint256 bondNet = msg.value - fee;
        if (bondNet == 0) revert ZeroAmount();

        // Deploying the token is an interaction with code we wrote (no callbacks into Stovia).
        token = address(new StoviaToken(name, symbol, uri, TOTAL_SUPPLY));

        uint64 nowTs = uint64(block.timestamp);
        uint64 deadline = nowTs + duration;
        uint64 revealEnd = deadline + REVEAL_WINDOW;

        Market storage m = _markets[token];
        m.creator = msg.sender;
        m.name = name;
        m.symbol = symbol;
        m.uri = uri;
        m.launchTs = nowTs;
        m.deadline = deadline;
        m.revealEnd = revealEnd;
        m.status = Status.Open;
        m.targetMcap = targetMcap;
        m.virtualNative = vN;
        m.virtualTokens = vT;
        m.realTokens = TOTAL_SUPPLY;
        m.lastTwapTs = nowTs;
        m.lastMcap = startMcap;
        m.bond = bondNet;

        treasuryAccrued += fee;
        _tokens.push(token);

        emit TokenLaunched(
            token, msg.sender, name, symbol, uri, targetMcap, nowTs, deadline, revealEnd, bondNet, fee
        );
    }

    /// @inheritdoc IStovia
    function buy(address token, uint256 minTokensOut) external payable nonReentrant returns (uint256 tokensOut) {
        Market storage m = _market(token);
        if (msg.value == 0) revert ZeroAmount();
        uint256 platformFee;
        uint256 creatorFee;
        uint256 newVN;
        uint256 newVT;
        (tokensOut, platformFee, creatorFee, newVN, newVT) = _quoteBuy(m, msg.value);
        if (tokensOut == 0) revert ZeroAmount();
        if (tokensOut > m.realTokens) revert InsufficientLiquidity();
        if (tokensOut < minTokensOut) revert SlippageExceeded();

        _accrueTwap(m);
        uint256 net = msg.value - platformFee - creatorFee;
        m.virtualNative = newVN;
        m.virtualTokens = newVT;
        m.realNative += net;
        m.realTokens -= tokensOut;
        m.creatorFeesAccrued += creatorFee;
        treasuryAccrued += platformFee;
        uint256 mcap = _mcap(newVN, newVT);
        m.lastMcap = mcap;

        emit Trade(token, msg.sender, true, msg.value, tokensOut, platformFee, creatorFee, newVN, newVT, mcap);

        // Interaction last. StoviaToken is a plain OZ ERC20 (no hooks).
        StoviaToken(token).transfer(msg.sender, tokensOut);
    }

    /// @inheritdoc IStovia
    function sell(address token, uint256 tokensIn, uint256 minNativeOut)
        external
        nonReentrant
        returns (uint256 nativeOut)
    {
        Market storage m = _market(token);
        if (tokensIn == 0) revert ZeroAmount();
        (uint256 gross, uint256 newVN, uint256 newVT) = _sellGross(m, tokensIn);
        if (gross == 0) revert ZeroAmount();
        if (gross > m.realNative) revert InsufficientLiquidity();
        uint256 platformFee = _bps(gross, platformFeeBps);
        uint256 creatorFee = _bps(gross, creatorFeeBps);
        nativeOut = gross - platformFee - creatorFee;
        if (nativeOut < minNativeOut) revert SlippageExceeded();

        _accrueTwap(m);
        m.virtualNative = newVN;
        m.virtualTokens = newVT;
        m.realNative -= gross;
        m.realTokens += tokensIn;
        m.creatorFeesAccrued += creatorFee;
        treasuryAccrued += platformFee;
        uint256 mcap = _mcap(newVN, newVT);
        m.lastMcap = mcap;

        emit Trade(token, msg.sender, false, nativeOut, tokensIn, platformFee, creatorFee, newVN, newVT, mcap);

        // Pull the tokens first (reverts if the seller's balance is short), then pay out.
        StoviaToken(token).pullFrom(msg.sender, tokensIn);
        _send(msg.sender, nativeOut);
    }

    /// @inheritdoc IStovia
    function poke(address token) external {
        _accrueTwap(_market(token));
    }

    /// @inheritdoc IStovia
    function claimCreatorFees(address token) external nonReentrant returns (uint256 amount) {
        Market storage m = _market(token);
        if (msg.sender != m.creator) revert Unauthorized();
        amount = m.creatorFeesAccrued;
        if (amount == 0) revert NothingToClaim();
        m.creatorFeesAccrued = 0;
        emit Claimed(token, msg.sender, KIND_CREATOR_FEES, amount);
        _send(msg.sender, amount);
    }

    // ═════════════════════════════════ bets ═════════════════════════════════

    /// @inheritdoc IStovia
    function commitBet(address token, bytes32 commitment) external payable nonReentrant {
        Market storage m = _market(token);
        if (m.status != Status.Open) revert MarketNotOpen();
        if (block.timestamp >= m.deadline) revert BettingClosed();
        if (msg.value == 0) revert ZeroAmount();
        if (commitment == bytes32(0)) revert InvalidCommitment();
        Bet storage b = _bets[token][msg.sender];
        if (b.amount != 0) revert AlreadyCommitted();

        b.commitment = commitment;
        b.amount = msg.value;
        m.committedTotal += msg.value;
        m.commitCount += 1;

        emit BetCommitted(token, msg.sender, commitment, msg.value);
    }

    /// @inheritdoc IStovia
    function revealBet(address token, uint8 side, bytes32 salt) external {
        Market storage m = _market(token);
        if (side != SIDE_SURVIVE && side != SIDE_DIE) revert InvalidSide();
        if (block.timestamp < m.deadline) revert RevealNotStarted();
        if (block.timestamp >= m.revealEnd) revert RevealWindowClosed();
        Bet storage b = _bets[token][msg.sender];
        if (b.amount == 0) revert NoBet();
        if (b.revealed) revert AlreadyRevealed();
        if (keccak256(abi.encode(token, msg.sender, side, salt)) != b.commitment) revert CommitmentMismatch();

        b.revealed = true;
        b.side = side;
        uint256 amount = b.amount;
        m.revealedTotal += amount;
        m.revealCount += 1;
        if (side == SIDE_SURVIVE) {
            m.survivePool += amount;
        } else {
            m.diePool += amount;
        }
        emit BetRevealed(token, msg.sender, side, amount);
    }

    /// @inheritdoc IStovia
    function settle(address token) external {
        Market storage m = _market(token);
        if (m.status != Status.Open) revert AlreadySettled();
        if (block.timestamp < m.revealEnd) revert RevealWindowOpen();
        _accrueTwap(m);
        // MIN_DURATION > 0 guarantees a non-zero denominator.
        uint256 twap = m.twapCumulative / (m.deadline - m.launchTs);
        m.twapMcap = twap;

        bool survived = twap >= m.targetMcap;
        if (survived) {
            m.status = Status.Survived;
        } else {
            m.status = Status.Died;
            // The bond joins the DIE side's pot; it is no longer claimable by the creator.
            m.bonusPool = m.bond;
            m.bondClaimed = true;
        }
        emit MarketSettled(
            token,
            survived,
            twap,
            m.targetMcap,
            m.survivePool,
            m.diePool,
            m.bonusPool,
            m.committedTotal - m.revealedTotal
        );
    }

    /// @inheritdoc IStovia
    function claimWinnings(address token) external nonReentrant returns (uint256 payout) {
        Market storage m = _market(token);
        if (m.status == Status.Open) revert NotSettled();
        Bet storage b = _bets[token][msg.sender];
        if (b.amount == 0) revert NoBet();
        if (!b.revealed) revert NotRevealed();
        if (b.claimed) revert AlreadyClaimed();
        bool refund;
        (payout, refund) = _payout(m, b);
        if (payout == 0) revert LosingBet();
        b.claimed = true;
        emit Claimed(token, msg.sender, refund ? KIND_REFUND : KIND_WINNINGS, payout);
        _send(msg.sender, payout);
    }

    /// @inheritdoc IStovia
    function claimBond(address token) external nonReentrant returns (uint256 amount) {
        Market storage m = _market(token);
        if (msg.sender != m.creator) revert Unauthorized();
        if (m.status != Status.Survived) revert NotSurvived();
        if (m.bondClaimed) revert AlreadyClaimed();
        m.bondClaimed = true;
        amount = m.bond;
        emit Claimed(token, msg.sender, KIND_BOND, amount);
        _send(msg.sender, amount);
    }

    /// @inheritdoc IStovia
    /// @dev Permissionless. Moves unrevealed stakes (and, when nobody revealed on the winning side,
    ///      the orphaned bonus) into treasuryAccrued; withdrawTreasury sends it to the treasury.
    function sweep(address token) external returns (uint256 amount) {
        Market storage m = _market(token);
        if (m.status == Status.Open) revert NotSettled();
        if (m.swept) revert AlreadySwept();
        amount = m.committedTotal - m.revealedTotal;
        uint256 winPool = m.status == Status.Survived ? m.survivePool : m.diePool;
        if (winPool == 0) amount += m.bonusPool;
        if (amount == 0) revert NothingToClaim();
        m.swept = true;
        treasuryAccrued += amount;
        emit Claimed(token, treasury, KIND_SWEEP, amount);
    }

    // ═════════════════════════════════ admin ═════════════════════════════════

    function setFees(uint16 platformFeeBps_, uint16 creatorFeeBps_) external onlyOwner {
        if (platformFeeBps_ > MAX_FEE_BPS || creatorFeeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        platformFeeBps = platformFeeBps_;
        creatorFeeBps = creatorFeeBps_;
        emit FeesUpdated(platformFeeBps_, creatorFeeBps_);
    }

    /// @dev Applies to future launches only; existing curves keep their own reserves.
    function setCurveParams(uint256 initialVirtualNative_, uint256 initialVirtualTokens_) external onlyOwner {
        if (
            initialVirtualNative_ == 0 || initialVirtualTokens_ == 0 || initialVirtualNative_ > MAX_VIRTUAL
                || initialVirtualTokens_ > MAX_VIRTUAL
        ) revert InvalidCurveParams();
        initialVirtualNative = initialVirtualNative_;
        initialVirtualTokens = initialVirtualTokens_;
        emit CurveParamsUpdated(initialVirtualNative_, initialVirtualTokens_);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasuryUpdated(treasury_);
    }

    function setKeeper(address keeper_) external onlyOwner {
        keeper = keeper_;
        emit KeeperUpdated(keeper_);
    }

    function withdrawTreasury() external onlyOwner nonReentrant returns (uint256 amount) {
        amount = treasuryAccrued;
        if (amount == 0) revert NothingToClaim();
        treasuryAccrued = 0;
        address to = treasury;
        emit Claimed(address(0), to, KIND_TREASURY, amount);
        _send(to, amount);
    }

    /// @dev Disabled: an ownerless Stovia could never withdraw the treasury accrual.
    function renounceOwnership() public view override onlyOwner {
        revert RenounceDisabled();
    }

    function owner() public view override(IStovia, Ownable) returns (address) {
        return super.owner();
    }

    // ═════════════════════════════════ views ═════════════════════════════════

    function getMarket(address token) external view returns (Market memory) {
        return _markets[token];
    }

    function getBet(address token, address bettor) external view returns (Bet memory) {
        return _bets[token][bettor];
    }

    function allTokens(uint256 offset, uint256 limit) external view returns (address[] memory out) {
        uint256 n = _tokens.length;
        if (offset >= n) return new address[](0);
        uint256 end = limit > n - offset ? n : offset + limit;
        out = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            out[i - offset] = _tokens[i];
        }
    }

    function tokenCount() external view returns (uint256) {
        return _tokens.length;
    }

    function currentMcap(address token) external view returns (uint256) {
        Market storage m = _market(token);
        return _mcap(m.virtualNative, m.virtualTokens);
    }

    function currentTwap(address token) external view returns (uint256) {
        Market storage m = _market(token);
        if (m.status != Status.Open) return m.twapMcap;
        uint256 t = block.timestamp < m.deadline ? block.timestamp : m.deadline;
        uint256 cum = m.twapCumulative;
        if (t > m.lastTwapTs) cum += m.lastMcap * (t - m.lastTwapTs);
        return cum / (m.deadline - m.launchTs);
    }

    function quoteBuy(address token, uint256 nativeIn)
        external
        view
        returns (uint256 tokensOut, uint256 platformFee, uint256 creatorFee)
    {
        Market storage m = _market(token);
        (tokensOut, platformFee, creatorFee,,) = _quoteBuy(m, nativeIn);
    }

    function quoteSell(address token, uint256 tokensIn)
        external
        view
        returns (uint256 nativeOut, uint256 platformFee, uint256 creatorFee)
    {
        Market storage m = _market(token);
        (uint256 gross,,) = _sellGross(m, tokensIn);
        platformFee = _bps(gross, platformFeeBps);
        creatorFee = _bps(gross, creatorFeeBps);
        nativeOut = gross - platformFee - creatorFee;
    }

    function payoutOf(address token, address bettor) external view returns (uint256 payout) {
        Market storage m = _markets[token];
        if (m.creator == address(0) || m.status == Status.Open) return 0;
        Bet storage b = _bets[token][bettor];
        if (!b.revealed || b.claimed) return 0;
        (payout,) = _payout(m, b);
    }

    function commitmentFor(address token, address bettor, uint8 side, bytes32 salt) external pure returns (bytes32) {
        return keccak256(abi.encode(token, bettor, side, salt));
    }

    // ═════════════════════════════════ internals ═════════════════════════════════

    function _market(address token) private view returns (Market storage m) {
        m = _markets[token];
        if (m.creator == address(0)) revert UnknownToken();
    }

    function _bps(uint256 amount, uint16 feeBps) private pure returns (uint256) {
        return (amount * feeBps) / BPS_DENOM;
    }

    function _ceilDiv(uint256 a, uint256 b) private pure returns (uint256) {
        return a == 0 ? 0 : (a - 1) / b + 1;
    }

    /// mcap = vN * TOTAL_SUPPLY / vT (wei).
    function _mcap(uint256 vN, uint256 vT) private pure returns (uint256) {
        return (vN * TOTAL_SUPPLY) / vT;
    }

    /// @dev newVT is rounded up so the curve never gives out more than the invariant allows.
    function _quoteBuy(Market storage m, uint256 nativeIn)
        private
        view
        returns (uint256 tokensOut, uint256 platformFee, uint256 creatorFee, uint256 newVN, uint256 newVT)
    {
        platformFee = _bps(nativeIn, platformFeeBps);
        creatorFee = _bps(nativeIn, creatorFeeBps);
        uint256 net = nativeIn - platformFee - creatorFee;
        uint256 vN = m.virtualNative;
        uint256 vT = m.virtualTokens;
        newVN = vN + net;
        newVT = _ceilDiv(vN * vT, newVN);
        tokensOut = vT - newVT;
    }

    /// @dev newVN is rounded up so the curve never pays out more than the invariant allows.
    function _sellGross(Market storage m, uint256 tokensIn)
        private
        view
        returns (uint256 gross, uint256 newVN, uint256 newVT)
    {
        uint256 vN = m.virtualNative;
        uint256 vT = m.virtualTokens;
        newVT = vT + tokensIn;
        newVN = _ceilDiv(vN * vT, newVT);
        gross = vN - newVN;
    }

    /// cumulative += lastMcap * (min(now, deadline) - lastTwapTs)
    function _accrueTwap(Market storage m) private {
        uint64 t = block.timestamp < m.deadline ? uint64(block.timestamp) : m.deadline;
        uint64 last = m.lastTwapTs;
        if (t > last) {
            m.twapCumulative += m.lastMcap * (t - last);
            m.lastTwapTs = t;
        }
    }

    /// Winner: stake + stake * (losingPool + bonus) / winningPool (rounded down, so the sum of all
    /// payouts never exceeds the pot). If nobody revealed on the winning side, every revealed
    /// bettor is refunded their stake.
    function _payout(Market storage m, Bet storage b) private view returns (uint256 payout, bool refund) {
        bool survived = m.status == Status.Survived;
        uint8 winningSide = survived ? SIDE_SURVIVE : SIDE_DIE;
        uint256 winPool = survived ? m.survivePool : m.diePool;
        uint256 losePool = survived ? m.diePool : m.survivePool;
        if (winPool == 0) return (b.amount, true);
        if (b.side != winningSide) return (0, false);
        payout = b.amount + (b.amount * (losePool + m.bonusPool)) / winPool;
    }

    function _send(address to, uint256 amount) private {
        (bool ok,) = payable(to).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
