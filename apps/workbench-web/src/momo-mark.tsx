import { useId } from 'react';

interface MarkProps {
  size?: number;
  className?: string;
}

export function MomoMark({ size = 36, className }: MarkProps) {
  const uid = useId().replaceAll(':', '');
  return (
    <svg
      aria-hidden="true"
      className={className}
      height={size}
      viewBox="0 0 64 64"
      width={size}
    >
      <defs>
        <linearGradient id={`${uid}-mark-bg`} x1="8" x2="57" y1="5" y2="60">
          <stop offset="0" stopColor="#f9dce3" />
          <stop offset=".52" stopColor="#e8b8ca" />
          <stop offset="1" stopColor="#b7c6e9" />
        </linearGradient>
        <linearGradient id={`${uid}-mark-hair`} x1="18" x2="46" y1="9" y2="53">
          <stop offset="0" stopColor="#453256" />
          <stop offset="1" stopColor="#a9567d" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" fill={`url(#${uid}-mark-bg)`} r="31" />
      <path
        d="M12 34c0-13 8-23 20-23s20 10 20 23v14H12z"
        fill={`url(#${uid}-mark-hair)`}
      />
      <path
        d="M17 31c-6 6-8 15-6 23 6-2 10-7 12-13zm30 0c6 6 8 15 6 23-6-2-10-7-12-13z"
        fill="#6e426e"
      />
      <path
        d="M25 48h14l5 10H20z"
        fill="#f7edf2"
        stroke="#dfcbd9"
        strokeWidth="1"
      />
      <ellipse cx="32" cy="33" fill="#f9e4dd" rx="15" ry="17" />
      <path
        d="M18 33c0-11 6-18 14-18 9 0 14 7 14 18-3-1-6-4-8-7-3 5-6 7-10 7-4 0-7-2-10-4z"
        fill={`url(#${uid}-mark-hair)`}
      />
      <ellipse cx="26" cy="34" fill="#30273e" rx="2" ry="3.2" />
      <ellipse cx="38" cy="34" fill="#30273e" rx="2" ry="3.2" />
      <circle cx="26.7" cy="33" fill="#fff" r=".75" />
      <circle cx="38.7" cy="33" fill="#fff" r=".75" />
      <ellipse cx="22" cy="39" fill="#df87a1" opacity=".48" rx="3" ry="1.5" />
      <ellipse cx="42" cy="39" fill="#df87a1" opacity=".48" rx="3" ry="1.5" />
      <path
        d="M30 41c1.2 1.8 2.8 1.8 4 0"
        fill="none"
        stroke="#a44a6f"
        strokeLinecap="round"
        strokeWidth="1.3"
      />
      <path
        d="m45 20 1.3 2.7 3 .4-2.2 2.1.5 3-2.6-1.4-2.7 1.4.5-3-2.2-2.1 3-.4z"
        fill="#f6df9a"
        stroke="#d8b658"
        strokeLinejoin="round"
        strokeWidth=".6"
      />
    </svg>
  );
}

export function MomoPortrait({ className }: { className?: string }) {
  const uid = useId().replaceAll(':', '');
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 240 220"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={`${uid}-halo`} cx=".38" cy=".3" r=".8">
          <stop offset="0" stopColor="#fff1eb" />
          <stop offset=".6" stopColor="#efc8d5" />
          <stop offset="1" stopColor="#b8c6e9" />
        </radialGradient>
        <linearGradient id={`${uid}-hair`} x1="66" x2="176" y1="33" y2="178">
          <stop offset="0" stopColor="#443159" />
          <stop offset=".55" stopColor="#7a4778" />
          <stop offset="1" stopColor="#c16e96" />
        </linearGradient>
        <linearGradient id={`${uid}-tail`} x1="20" x2="220" y1="80" y2="205">
          <stop offset="0" stopColor="#4d385f" />
          <stop offset="1" stopColor="#b8608d" />
        </linearGradient>
        <linearGradient id={`${uid}-hood`} x1="76" x2="168" y1="166" y2="220">
          <stop offset="0" stopColor="#fffaf5" />
          <stop offset="1" stopColor="#eee0ef" />
        </linearGradient>
        <linearGradient id={`${uid}-skin`} x1="96" x2="145" y1="55" y2="145">
          <stop offset="0" stopColor="#fff3ec" />
          <stop offset="1" stopColor="#f7dcd6" />
        </linearGradient>
      </defs>
      <circle cx="120" cy="108" fill={`url(#${uid}-halo)`} r="104" />
      <g fill="#fff" opacity=".85">
        <path d="m42 47 2.2 6.4 6.6 2.1-6.6 2.2-2.2 6.5-2.1-6.5-6.6-2.2 6.6-2.1z" />
        <path d="m200 36 1.6 4.4 4.6 1.5-4.6 1.5-1.6 4.5-1.5-4.5-4.6-1.5 4.6-1.5z" />
        <circle cx="205" cy="146" r="3.2" />
      </g>
      <path
        d="M73 80c-16 17-25 42-24 66 1 22 9 37 25 45 3-26 5-46 16-65zm94 0c16 17 25 42 24 66-1 22-9 37-25 45-3-26-5-46-16-65z"
        fill={`url(#${uid}-tail)`}
      />
      <path
        d="M77 51c16-17 70-17 86 0 14 15 14 36 12 57-3 35-21 57-55 57s-52-22-55-57c-2-21-2-42 12-57z"
        fill={`url(#${uid}-hair)`}
      />
      <path
        d="M74 188c2-34 19-51 46-51s44 17 46 51z"
        fill={`url(#${uid}-hood)`}
        stroke="#dfccdd"
        strokeWidth="1.5"
      />
      <path
        d="M108 132h24v22h-24z"
        fill="#f8ded8"
        stroke="#e3bcc2"
        strokeWidth="1"
      />
      <ellipse cx="120" cy="93" fill={`url(#${uid}-skin)`} rx="36" ry="42" />
      <ellipse cx="85" cy="98" fill="#f8e2dc" rx="5" ry="9" />
      <ellipse cx="155" cy="98" fill="#f8e2dc" rx="5" ry="9" />
      <path
        d="M84 87c1-28 14-46 35-46 22 0 35 18 37 46-7-3-13-9-17-17-7 12-16 18-28 18-10 0-19-4-27-9-1 4 0 7 0 8z"
        fill={`url(#${uid}-hair)`}
      />
      <path
        d="M86 78c-7 21-5 49 6 64-14-7-19-25-17-45 1-12 5-21 11-19zm68 0c7 21 5 49-6 64 14-7 19-25 17-45-1-12-5-21-11-19z"
        fill="#68416e"
      />
      <path
        d="M93 82c7 3 12 8 14 14 3-5 6-9 10-12 4 6 8 12 10 20 2 10-1 27-9 35-5 5-12 8-20 8-10 0-19-6-23-16-5-12-3-33 5-44 4-4 9-6 13-5z"
        fill={`url(#${uid}-skin)`}
        opacity=".72"
      />
      <path
        d="M95 98c4-4 9-4 13 0-1 6-4 10-8 12-4-2-6-6-5-12zm32 0c4-4 9-4 13 0 1 6-1 10-5 12-4-2-7-6-8-12z"
        fill="#fffaf8"
        stroke="#4d354f"
        strokeWidth="1.3"
      />
      <ellipse cx="101" cy="103" fill="#3b2c46" rx="5.2" ry="8.2" />
      <ellipse cx="133" cy="103" fill="#3b2c46" rx="5.2" ry="8.2" />
      <circle cx="99.4" cy="100.4" fill="#fff" r="2" />
      <circle cx="131.4" cy="100.4" fill="#fff" r="2" />
      <circle cx="103" cy="106" fill="#d6859f" r="1.5" />
      <circle cx="135" cy="106" fill="#d6859f" r="1.5" />
      <path
        d="M117 111c1.5 2.2 3.8 2.2 5.3 0"
        fill="none"
        stroke="#c88693"
        strokeLinecap="round"
        strokeWidth="1.2"
      />
      <path
        d="M111 122c5 4 12 4 17 0-2 6-5 9-9 9-3 0-6-3-8-9z"
        fill="#9b4567"
      />
      <path
        d="M114 127c3 1 6 1 9 0"
        fill="none"
        stroke="#e7a0b6"
        strokeLinecap="round"
        strokeWidth="1.2"
      />
      <ellipse cx="94" cy="115" fill="#dc8ca2" opacity=".45" rx="7" ry="3.2" />
      <ellipse cx="146" cy="115" fill="#dc8ca2" opacity=".45" rx="7" ry="3.2" />
      <path
        d="m164 63 3.2 6.5 7.1.9-5.3 4.9 1.3 7-6.3-3.4-6.2 3.4 1.2-7-5.2-4.9 7.1-.9z"
        fill="#f7e1a4"
        stroke="#d7b45d"
        strokeLinejoin="round"
        strokeWidth="1.2"
      />
      <path
        d="m76 49 2.3 4.8 5.3.8-3.8 3.7.9 5.2-4.7-2.5-4.7 2.5.9-5.2-3.8-3.7 5.3-.8z"
        fill="#f8e8b5"
      />
      <path
        d="M104 154h32l-7 18h-18z"
        fill="#f1e5f1"
        stroke="#d8c4dc"
        strokeWidth="1"
      />
      <path
        d="m120 155 10 7-10 12-10-12z"
        fill="#c8799a"
        stroke="#a95173"
        strokeLinejoin="round"
      />
      <path
        d="M72 191c4-13 15-23 29-27m67 27c-4-13-15-23-29-27"
        fill="none"
        stroke="#d9c6dc"
        strokeLinecap="round"
        strokeWidth="2"
      />
      <g fill="#fff" opacity=".9">
        <path d="m208 92 1.4 3.8 4 .9-3 2.7.5 4-3.4-1.8-3.5 1.8.5-4-3-2.7 4-.9z" />
        <circle cx="32" cy="151" r="3" />
      </g>
    </svg>
  );
}
