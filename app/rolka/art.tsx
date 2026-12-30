import type { ReactNode } from "react";
import s from "./reel.module.css";

const white = "var(--surface)";
const peach = "var(--peach)";
const orange = "var(--accent)";
const lilac = "var(--lilac)";
const ink = "var(--ink)";

function Spark({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return <path transform={`translate(${x} ${y}) scale(${size})`} fill={white}
    d="M0-15Q2-2 13 0 2 2 0 15-2 2-13 0-2-2 0-15Z"/>;
}

function Picture({ children }: { children: ReactNode }) {
  return (
    <svg className={s.picture} viewBox="0 0 400 320" fill="none" stroke={ink}
      strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="198" cy="285" rx="118" ry="12" stroke="none" fill="var(--shade)" />
      {children}
      <g className={s.glints}>
        <Spark x={61} y={216} size={.85}/><Spark x={334} y={83}/>
        <path stroke={orange} strokeWidth="4" d="M79 55 68 42m25 6-4-17m-20 38-17-5"/>
      </g>
    </svg>
  );
}

function Envelope() {
  return <>
    <rect x="-45" y="-32" width="90" height="64" rx="8" fill={white}/>
    <path d="m-42 29 31-31h22l31 31" fill={lilac}/>
    <path d="m-43-28 37 32q6 5 12 0l37-32" fill={white}/>
    <circle cx="39" cy="-25" r="13" fill={orange}/>
    <path d="M39-30v5m0 5v.1" stroke={white} strokeWidth="3.5"/>
  </>;
}

function Parcel() {
  return <>
    <path fill={peach} d="M-104-55-8-98l112 35V60L8 108l-112-43Z"/>
    <path fill="var(--parcel-side)" d="m8-15 96-48V60L8 108Z"/>
    <path fill="var(--accent-soft)" d="M-104-55-8-98l112 35L8-15Z"/>
    <path fill={orange} d="m-66-72 26-12L71-47v39L54-6l-12 12v-39Z"/>
    <path d="m42-33 29-14M-87 48l25 10m-25-20 15 6"/>
    <g transform="translate(-65 -17) skewY(20)">
      <rect width="54" height="44" rx="4" fill={white}/>
      <path d="M9 10h20M9 17h30M9 27v8m5-8v8m6-8v8m4-8v8m8-8v8m5-8v8m7-8v8"/>
    </g>
  </>;
}

function Clock() {
  return <>
    <circle r="53" fill={orange} cx="5" cy="4"/>
    <circle r="53" fill={lilac}/>
    <circle r="42" fill={white}/>
    <path d="M0-34v4M0 34v-4M-34 0h4m64 0h-4"/>
    <path d="M0-24V0l19 11" strokeWidth="5"/>
    <circle r="5" fill={orange}/>
  </>;
}

export function Orders() {
  return <Picture>
    <path d="M44 168c-26-52 57-108 151-101s166 53 154 107" strokeDasharray="4 9" strokeWidth="2"/>
    <g className={s.back}>
      <g transform="translate(255 42) rotate(13)">
        <rect width="76" height="96" x="-35" y="-12" rx="7" fill={white}/>
        <path d="M-8 9h33M-8 30h33M-8 51h23"/>
        <path d="m-24 8 4 4 7-10m-11 27 4 4 7-10m-11 27 4 4 7-10" stroke={orange} strokeWidth="3.5"/>
      </g>
    </g>
    <g className={s.subject}><g transform="translate(193 173) rotate(-5)"><Parcel/></g></g>
    <g className={s.detail}><g transform="translate(87 118) rotate(-16)"><Envelope/></g></g>
    <g className={s.float}>
      <g transform="translate(290 223) rotate(13)"><Clock/></g>
      <path d="m334 178 13-16m-4 30 19-9" strokeWidth="4"/>
    </g>
  </Picture>;
}

function Backpack() {
  return <>
    <path d="M-14-43v-9a14 12 0 0 1 28 0v9" strokeWidth="6"/>
    <path fill={lilac} d="M-35-32C-59-34-61 7-51 26l15-3m70-55c26-3 28 39 17 58l-16-3"/>
    <path fill={orange} d="M-43-6q1-42 43-42T43-6l4 44q1 18-16 18h-62q-17 0-16-18Z"/>
    <path d="M-35-3q1-36 35-36T35-3" stroke={peach}/>
    <path d="M33-12l3 9" strokeWidth="4"/>
    <rect x="-11" y="-28" width="22" height="19" rx="4" fill={peach}/>
    <path d="M-3-22v7m6-7v7" strokeWidth="2"/>
    <rect x="-34" y="6" width="68" height="40" rx="10" fill={lilac}/>
    <path d="M-33 18h66m-13 0v9"/>
    <path d="M-22 35h13" stroke={white} strokeWidth="4"/>
  </>;
}

export function Product() {
  return <Picture>
    <g className={s.back}>
      <rect x="113" y="46" width="195" height="217" rx="20" transform="rotate(12 210 154)" fill={lilac}/>
    </g>
    <g className={s.subject}>
      <g transform="translate(195 152) rotate(-7)">
        <rect x="-112" y="-122" width="224" height="244" rx="20" fill={white}/>
        <rect x="-98" y="-108" width="196" height="146" rx="13" fill={peach} stroke="none"/>
        <g transform="translate(6 -32) rotate(4)"><Backpack/></g>
        <path strokeWidth="7" d="M-87 64h99"/>
        <path strokeWidth="5" d="M-87 83H42m-129 16H2" stroke="var(--control-line)"/>
      </g>
    </g>
    <g className={s.float}>
      <g transform="translate(280 204) rotate(40)">
        <rect x="-14" y="-81" width="28" height="143" rx="7" fill={orange}/>
        <path d="M-14-61h28v12h-28Z" fill={lilac}/>
        <path d="M-14 54v7L0 88l14-27v-7l-7 4-7-4-7 4Z" fill={white}/>
        <path d="M-6 77H6L0 88Z" fill={ink}/>
        <path stroke={peach} d="M-5-39v83"/>
      </g>
    </g>
    <g className={s.detail}><Spark x={129} y={90} size={1.15}/><Spark x={151} y={71} size={.54}/></g>
  </Picture>;
}

export function Reply() {
  return <Picture>
    <g className={s.back}>
      <g transform="rotate(-8 150 100)">
        <path fill={lilac} d="M121 51h125q25 0 25 25v54q0 26-25 26h-92l-32 25v-25q-26 0-26-26V76q0-25 25-25Z"/>
        {[145,182,219].map(x => <circle key={x} cx={x} cy="102" r="8" fill={ink}/>)}
      </g>
    </g>
    <g className={s.subject}>
      <g transform="rotate(6 224 193)">
        <path fill={white} d="M150 123h144q29 0 29 29v70q0 28-29 28v29l-40-29H150q-30 0-30-28v-70q0-29 30-29Z"/>
        <path d="M155 161h104" strokeWidth="8" stroke={orange}/>
        <path d="M155 186h132m-132 20h86" strokeWidth="6"/>
      </g>
    </g>
    <g className={s.detail}>
      <g transform="translate(110 244) rotate(-12)">
        <circle r="33" fill={peach}/><path d="m-14-1 10 11 20-20" strokeWidth="6"/>
      </g>
    </g>
    <g className={s.float}>
      <path fill={orange} d="m246 104 94-67-19 91-25-17-20 16-4-24Z" transform="translate(-16 -10)"/>
      <path d="m256 93 68-66-44 74-20 16Z" fill={white}/>
    </g>
  </Picture>;
}

function Lens() {
  return <>
    <rect x="-13" width="26" height="81" rx="13" y="48" fill={orange}/>
    <path d="M-13 77h26"/>
    <circle r="60" fill={lilac}/>
    <circle r="49" fill={white}/>
    <g transform="rotate(42)">
      <path d="M-25 15V-2M0 15v-40M25 15V-8" stroke={orange} strokeWidth="11"/>
      <path d="M-28 27h56"/>
    </g>
  </>;
}

export function Compare() {
  return <Picture>
    <g className={s.subject}>
      <g transform="rotate(-7 175 164)">
        <rect x="75" y="66" width="238" height="182" rx="19" fill={white}/>
        <path d="M75 110h238V85q0-19-19-19H94q-19 0-19 19Z" fill={lilac}/>
        {[97,113,129].map(x => <circle key={x} cx={x} cy="88" r="3" fill={ink}/>)}
        <g transform="translate(102 138) scale(.96)">
          <path fill={peach} d="M0 0h58v53H0z"/>
          <path fill={orange} d="M58 14h18l16 21v18H58z"/>
          <path fill={white} d="M65 21h9l10 14H65z"/>
          <path d="M-12 17h30m-25 12h20m-16 12h12" strokeWidth="3.5"/>
          {[18, 74].map(x => <g key={x}>
            <circle cx={x} cy="54" r="10" fill={lilac}/>
            <circle cx={x} cy="54" r="2" fill={ink}/>
          </g>)}
        </g>
      </g>
    </g>
    <g className={s.detail}>
      <g transform="translate(260 62) rotate(12)">
        <path d="M-63 0-34-28h63a8 8 0 0 1 8 8v40a8 8 0 0 1-8 8h-63Z" fill={peach}/>
        <circle cx="-37" cy="0" r="5" fill={white}/>
        <path d="M-17 1H15" strokeWidth="6"/>
      </g>
    </g>
    <g className={s.float}><g transform="translate(258 178) rotate(-42)"><Lens/></g></g>
  </Picture>;
}

export function Finale() {
  return (
    <svg className={s.bookends} viewBox="0 0 400 711" fill="none" stroke={ink}
      strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
      <g className={s.back}>
        <path d="M-10 144C48 150 86 31 189 79s145 76 211 9M-14 608c80-87 170 46 243 20s92-110 196-51"
          strokeDasharray="5 10" strokeWidth="2"/>
        <g transform="translate(88 98) rotate(-15) scale(.81)"><Envelope/></g>
        <g transform="translate(313 596) rotate(12) scale(.5)"><Parcel/></g>
      </g>
      <g className={s.glints}>
        <Spark x={281} y={105} size={1.4}/><Spark x={311} y={72} size={.7}/>
        <Spark x={90} y={569} size={1.4}/><Spark x={130} y={620} size={.8}/>
      </g>
    </svg>
  );
}
