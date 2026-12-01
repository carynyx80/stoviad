// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Stovia — sealed survival markets on Elysium (EVM).
/// @notice SHARED SPEC. Every package (contracts, web, backend, resolver) codes against this file.
///         Native gas token (HYPE on Kinetiq Elysium) is used for all amounts, in wei (18 decimals).
///
/// Lifecycle per token (market id == token address):
///   launchToken ──► Open (trade + commitBet until `deadline`)
///               ──► Revealing (revealBet in [deadline, revealEnd))
///               ──► settle() at/after revealEnd ──► Survived | Died
///   Survived: creator claimBond(); SURVIVE-side revealers claimWinnings().
///   Died:     bond joins the DIE winners' pot; DIE-side revealers claimWinnings().
///   If nobody revealed on the winning side, revealed bettors are refunded their stake and the
///   orphaned bond (Died case) goes to the treasury.
///   sweep(token) (permissionless, after settle): unrevealed stakes -> treasury.
///
/// Commitment: keccak256(abi.encode(token, bettor, side, salt)) with side uint8 (1 SURVIVE, 2 DIE)
///             and salt bytes32. The stake amount is msg.value and is public; the side is sealed.
///
/// Bonding curve: constant product on virtual reserves (pump-style). Each token has a fixed
/// TOTAL_SUPPLY (1e9 * 1e18) minted to this contract at launch. Fees are taken on the native side:
/// platformFeeBps -> treasury accrual, creatorFeeBps -> creator accrual.
///   buy:  net = value - fees; tokensOut = vT - (vN * vT) / (vN + net)
///   sell: gross = vN - (vN * vT) / (vT + tokensIn); out = gross - fees
///   mcap  = vN * TOTAL_SUPPLY / vT     (wei)
/// TWAP: step-hold integral of mcap from launch to deadline; twap = cumulative / (deadline - launchTs).
///   Accrued on every trade and by poke(); post-deadline time never counts.
interface IStovia {
    // ───────── types ─────────
    enum Status { Open, Survived, Died }

    struct Market {
        address creator;
        string name;
        string symbol;
        string uri;
        uint64 launchTs;
        uint64 deadline;
        uint64 revealEnd;
        Status status;
        uint256 targetMcap;      // wei
        uint256 virtualNative;   // curve state
        uint256 virtualTokens;
        uint256 realNative;      // native held for the curve (excl. fees, bets, bond)
        uint256 realTokens;      // tokens still held by the curve
        uint256 twapCumulative;  // sum(mcap * dt)
        uint64 lastTwapTs;
        uint256 lastMcap;
        uint256 twapMcap;        // set at settle
        uint256 bond;            // net of platform fee
        bool bondClaimed;
        uint256 committedTotal;  // sum of all stakes
        uint256 revealedTotal;
        uint256 survivePool;     // revealed SURVIVE stakes
        uint256 diePool;         // revealed DIE stakes
        uint256 bonusPool;       // bond moved into the DIE pot on Died
        uint32 commitCount;
        uint32 revealCount;
        bool swept;
        uint256 creatorFeesAccrued;
    }

    struct Bet {
        bytes32 commitment;
        uint256 amount;
        uint8 side;      // 0 until revealed
        bool revealed;
        bool claimed;
    }

    // ───────── events (indexers rely on these exact signatures) ─────────
    event TokenLaunched(
        address indexed token,
        address indexed creator,
        string name,
        string symbol,
        string uri,
        uint256 targetMcap,
        uint64 launchTs,
        uint64 deadline,
        uint64 revealEnd,
        uint256 bond,
        uint256 platformFee
    );
    event Trade(
        address indexed token,
        address indexed trader,
        bool isBuy,
        uint256 nativeAmount,   // buy: value paid incl fees; sell: native received after fees
        uint256 tokenAmount,
        uint256 platformFee,
        uint256 creatorFee,
        uint256 virtualNative,
        uint256 virtualTokens,
        uint256 mcap
    );
    event BetCommitted(address indexed token, address indexed bettor, bytes32 commitment, uint256 amount);
    event BetRevealed(address indexed token, address indexed bettor, uint8 side, uint256 amount);
    event MarketSettled(
        address indexed token,
        bool survived,
        uint256 twapMcap,
        uint256 targetMcap,
        uint256 survivePool,
        uint256 diePool,
        uint256 bonusPool,
        uint256 unrevealed
    );
    /// kind: 0 Winnings, 1 Refund, 2 Bond, 3 CreatorFees, 4 Sweep, 5 TreasuryWithdraw
    event Claimed(address indexed token, address indexed recipient, uint8 kind, uint256 amount);
    event FeesUpdated(uint16 platformFeeBps, uint16 creatorFeeBps);
    event CurveParamsUpdated(uint256 initialVirtualNative, uint256 initialVirtualTokens);
    event TreasuryUpdated(address treasury);
    event KeeperUpdated(address keeper);

    // ───────── constants / config views ─────────
    function TOTAL_SUPPLY() external view returns (uint256);           // 1e27
    function REVEAL_WINDOW() external view returns (uint64);           // 24h
    function MIN_DURATION() external view returns (uint64);            // 1h
    function MAX_DURATION() external view returns (uint64);            // 30d
    function MAX_FEE_BPS() external view returns (uint16);             // 500
    function SIDE_SURVIVE() external view returns (uint8);             // 1
    function SIDE_DIE() external view returns (uint8);                 // 2
    function platformFeeBps() external view returns (uint16);          // default 10
    function creatorFeeBps() external view returns (uint16);           // default 10
    function initialVirtualNative() external view returns (uint256);   // default 30 ether
    function initialVirtualTokens() external view returns (uint256);   // default 1_073_000_000e18
    function treasury() external view returns (address);
    function keeper() external view returns (address);
    function treasuryAccrued() external view returns (uint256);
    function owner() external view returns (address);                  // OZ Ownable2Step

    // ───────── launch & trade ─────────
    /// msg.value = bond (> 0). Platform fee (platformFeeBps of bond) goes to treasury accrual.
    /// duration in seconds, MIN_DURATION..MAX_DURATION. targetMcap must exceed the starting mcap.
    /// Deploys a StoviaToken (ERC20, 18 decimals) and returns its address.
    function launchToken(
        string calldata name,
        string calldata symbol,
        string calldata uri,
        uint256 targetMcap,
        uint64 duration
    ) external payable returns (address token);

    function buy(address token, uint256 minTokensOut) external payable returns (uint256 tokensOut);
    /// No ERC20 approval needed: StoviaToken lets the Stovia contract pull from the seller.
    function sell(address token, uint256 tokensIn, uint256 minNativeOut) external returns (uint256 nativeOut);
    function poke(address token) external;
    function claimCreatorFees(address token) external returns (uint256);

    // ───────── bets ─────────
    function commitBet(address token, bytes32 commitment) external payable;
    function revealBet(address token, uint8 side, bytes32 salt) external;
    function settle(address token) external;
    function claimWinnings(address token) external returns (uint256);
    function claimBond(address token) external returns (uint256);
    function sweep(address token) external returns (uint256);

    // ───────── admin (owner) ─────────
    function setFees(uint16 platformFeeBps_, uint16 creatorFeeBps_) external;
    function setCurveParams(uint256 initialVirtualNative_, uint256 initialVirtualTokens_) external;
    function setTreasury(address treasury_) external;
    function setKeeper(address keeper_) external;
    function withdrawTreasury() external returns (uint256);   // sends treasuryAccrued to treasury

    // ───────── views ─────────
    function getMarket(address token) external view returns (Market memory);
    function getBet(address token, address bettor) external view returns (Bet memory);
    function allTokens(uint256 offset, uint256 limit) external view returns (address[] memory);
    function tokenCount() external view returns (uint256);
    function currentMcap(address token) external view returns (uint256);
    /// TWAP as it would be if settled now (holds last mcap to min(now, deadline)).
    function currentTwap(address token) external view returns (uint256);
    function quoteBuy(address token, uint256 nativeIn) external view returns (uint256 tokensOut, uint256 platformFee, uint256 creatorFee);
    function quoteSell(address token, uint256 tokensIn) external view returns (uint256 nativeOut, uint256 platformFee, uint256 creatorFee);
    /// Amount claimWinnings would pay now (0 if not settled / losing / claimed / unrevealed).
    function payoutOf(address token, address bettor) external view returns (uint256);
    function commitmentFor(address token, address bettor, uint8 side, bytes32 salt) external pure returns (bytes32);
}
