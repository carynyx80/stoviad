import { ImageResponse } from "next/og";

export const alt = "Stoxhome — sealed survival markets on Elysium";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function TwitterImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#030604", gap: 36 }}>
        <svg width="220" height="220" viewBox="20 20 92 92">
          <path d="M66 24 A42 42 0 0 1 66 108 A21 21 0 0 1 66 66 A21 21 0 0 0 66 24 Z" fill="#0a4f28" />
          <circle cx="66" cy="66" r="42" fill="none" stroke="#2f9e5b" strokeWidth="2" />
        </svg>
        <div style={{ display: "flex", fontSize: 84, letterSpacing: 10, color: "#2f9e5b", fontFamily: "serif" }}>Stoxhome</div>
        <div style={{ display: "flex", fontSize: 28, letterSpacing: 6, color: "#0a4f28", textTransform: "uppercase" }}>Sealed survival markets on Elysium</div>
      </div>
    ),
    size,
  );
}
