import { ImageResponse } from "next/og";

export const alt = "Stoxhome — sealed survival markets on Elysium";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function TwitterImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#030604", gap: 36 }}>
        <svg width="220" height="220" viewBox="0 0 128 128">
          <circle cx="64" cy="64" r="56" fill="none" stroke="#22c55e" strokeWidth="5" />
          <circle cx="64" cy="64" r="46" fill="none" stroke="#22c55e" strokeWidth="2.5" opacity="0.6" />
          <path d="M59.65 95Q57.3 95 54.66 94.5Q52.01 93.99 49.71 93.11Q47.4 92.23 46.06 91.06Q45.64 90.64 45.51 90.22Q45.39 89.8 45.55 88.96L47.9 75.79Q48.15 74.28 49.24 74.28Q50.25 74.28 50.25 75.96L50.34 79.23Q50.5 86.27 52.77 89.38Q55.03 92.48 60.15 92.48Q64.85 92.48 67.95 89.09Q71.06 85.69 71.06 79.98Q71.06 76.29 69.04 72.26Q67.03 68.24 63.42 64.21Q59.14 59.43 57.09 55.48Q55.03 51.54 55.03 47.18Q55.03 43.74 56.71 40.51Q58.39 37.28 61.79 35.14Q65.19 33 70.47 33Q77.77 33 81.63 36.27Q82.8 37.2 82.47 39.04L80.12 51.29Q79.87 52.55 78.94 52.55Q78.02 52.55 77.85 51.12L77.77 49.36Q77.43 42.56 75.88 39Q74.33 35.43 69.72 35.43Q66.36 35.43 64.35 36.94Q62.33 38.45 61.41 40.68Q60.49 42.9 60.49 45.08Q60.49 47.51 61.16 49.74Q61.83 51.96 63.47 54.44Q65.1 56.91 67.95 60.43Q71.98 65.22 74.25 69.58Q76.51 73.94 76.51 78.05Q76.51 83 74.29 86.82Q72.06 90.64 68.29 92.82Q64.51 95 59.65 95Z" fill="#22c55e" />
        </svg>
        <div style={{ display: "flex", fontSize: 84, letterSpacing: 10, color: "#22c55e", fontFamily: "serif" }}>Stoxhome</div>
        <div style={{ display: "flex", fontSize: 28, letterSpacing: 6, color: "#0a4f28", textTransform: "uppercase" }}>Sealed survival markets on Elysium</div>
      </div>
    ),
    size,
  );
}
