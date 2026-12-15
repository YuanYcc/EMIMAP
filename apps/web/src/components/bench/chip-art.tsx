// 电路仅作产品插画，与实测数据分开。
export function ChipArt() {
  return (
    <svg
      className="jimi-art"
      viewBox="0 0 380 300"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="chip-border" x1=".1" x2=".75" y2="1">
          <stop stopColor="#d2f8ff" />
          <stop offset=".35" stopColor="#4fc5ff" />
          <stop offset="1" stopColor="#2187f8" />
        </linearGradient>
        <linearGradient id="chip-face" x1=".05" x2=".8" y2="1">
          <stop stopColor="#1984fc" />
          <stop offset="1" stopColor="#023988" />
        </linearGradient>
        <pattern id="solder" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1" fill="#c3eaff" opacity=".55" />
        </pattern>
      </defs>
      <g transform="translate(186 147) rotate(-13)">
        {[0, 90, 180, 270].map((angle, side) => (
          <g key={angle} transform={"rotate(" + angle + ")"}>
            {Array.from({ length: 12 }, (_, i) => {
              const y = i * 9 - 49.5;
              const end = 84 + ((i * 11 + side * 5) % 4) * 10;
              const length = 136 + (i % 3) * 35;
              const offset = (i - 5.5) * 11;
              return (
                <g key={i}>
                  <path
                    d={
                      "M60 " +
                      y +
                      "H" +
                      end +
                      "l" +
                      Math.abs(offset) +
                      " " +
                      offset +
                      "H" +
                      length
                    }
                    stroke="#5cbcff"
                    strokeOpacity={i % 2 ? 0.48 : 0.75}
                    strokeWidth={i % 3 === 0 ? 1.6 : 0.75}
                  />
                  <circle
                    cx={length}
                    cy={y + offset}
                    r="2.2"
                    stroke="#75d7ff"
                    strokeOpacity=".85"
                  />
                  <rect
                    x="63"
                    y={y - 2}
                    width="12"
                    height="4"
                    rx="1.5"
                    fill="url(#chip-border)"
                  />
                </g>
              );
            })}
          </g>
        ))}
        <rect
          x="-68"
          y="-64"
          width="136"
          height="138"
          rx="17"
          fill="#011d48"
          opacity=".86"
        />
        <rect
          x="-68"
          y="-68"
          width="136"
          height="136"
          rx="17"
          fill="#103f83"
          stroke="#67caff"
          strokeWidth="1.5"
        />
        <rect
          x="-61"
          y="-61"
          width="122"
          height="122"
          rx="13"
          fill="url(#solder)"
          stroke="#80ceff"
          strokeOpacity=".5"
        />
        <rect
          x="-49"
          y="-49"
          width="98"
          height="98"
          rx="12"
          fill="url(#chip-face)"
          stroke="url(#chip-border)"
          strokeWidth="2"
        />
        <circle cx="-38" cy="39" r="2.5" fill="#99dcff" />
        <path d="m-28-14 20-9 16 7 20-8v40l-20 8-16-7-20 9Z" fill="#e0f4ff" />
        <path d="m-8-23 16 7v40l-16-7Z" fill="#68c3ff" />
        <path d="m-20 8 40-24L2 14l-4-14Z" fill="#1251a8" />
      </g>
    </svg>
  );
}
