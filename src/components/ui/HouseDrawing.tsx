import styles from './ScrollVideoHero.module.css';

// Coordinates follow the roof, courtyard glazing and stairs in the 1424 × 801 poster.
export default function HouseDrawing() {
  return (
    <svg className={styles.drawing} viewBox="0 0 1424 801" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <g stroke="#ffe8b0" strokeWidth="2">
        <path pathLength="1" d="M70 228H674V257H982M962 260L1216 175H1424M1424 204H1230L1100 254" />
        <path pathLength="1" d="M1424 505H1138V315H610V275H330L185 255M185 228H674" />
        <path pathLength="1" d="M499 499V278H610V499M648 497V315H927V497M1108 497V317" />
      </g>
      <g stroke="#ffdb86" strokeWidth="1.5">
        <path pathLength="1" d="M365 509H1032M994 523H628L614 540H984M965 556H597L575 578H936M562 597H914" />
        <path pathLength="1" d="M700 496V316M752 316V496M804 496V316M855 316V496M922 315V496" />
        <path pathLength="1" d="M1185 263V477M1277 239V489M1353 217V501M910 267H673V281H606" />
      </g>
      <g stroke="#fff0c7" strokeDasharray="6 7" opacity=".6">
        <path d="M500 130V606M674 128V595M1138 110V588M120 228H1290M435 315H1400M340 505H1424" />
      </g>
      <g fill="#fff5d7" stroke="#e0ac50" strokeWidth="2">
        <circle cx="674" cy="228" r="4" />
        <circle cx="1138" cy="315" r="4" />
        <circle cx="1216" cy="175" r="4" />
        <circle cx="648" cy="315" r="4" />
        <circle cx="927" cy="497" r="4" />
      </g>
    </svg>
  );
}
