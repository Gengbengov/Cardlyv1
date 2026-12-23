import { useId } from 'react';
import type { Achievement } from './activity';
import { Flame, Icon } from './components';
import './awards.css';

export function StudySymbol({ name }: { name: 'book' | 'fire' | 'aim' | 'practice' }) {
  if (name === 'fire') return <Flame />;
  return <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
    {name === 'book' ? <>
      <path d="M3 11q10-4 21 2 11-6 21-2v29q-10-2-19 2h-4q-9-4-19-2Z" fill="#3551cb"/>
      <path d="M6 8q9-3 18 2 9-5 18-2v28q-9-3-18 3-9-6-18-3Z" fill="#7997ff"/>
      <path d="M24 10q9-5 18-2v28q-9-3-18 3Z" fill="#5576ed"/>
      <path d="M10 15q5-1 10 1m-10 5q5-1 10 1m-10 5q4-1 7 0m11-11q5-2 10-1m-10 7q5-2 10-1m-10 7q5-2 9-1" fill="none" strokeWidth="2.2" strokeLinecap="round" stroke="#f2f6ff"/>
      <path fill="#ffcb57" d="M31 6.7q4-1 7-.7v12l-3.5-2-3.5 3Z"/>
    </> : name === 'aim' ? <>
      <circle cx="22" cy="26" r="20" fill="#e34f65"/>
      <circle cx="22" cy="25" r="18" fill="#ff7c82"/>
      <circle cx="22" cy="25" r="13.5" fill="#fff1eb"/>
      <circle cx="22" cy="25" r="9" fill="#f25768"/>
      <circle cx="22" cy="25" r="4" fill="#fff1eb"/>
      <path d="M22 25 40 7" stroke="#434590" strokeLinecap="round" strokeWidth="3.4"/>
      <path d="m32 15-1-7 8-7 1 7 7 1-7 7Z" fill="#435dd7"/>
      <path d="m32 15-1-7 8-7 1 7Z" fill="#8197ff"/>
    </> : <>
      <rect x="5" y="10" width="29" height="33" rx="5" transform="rotate(-14 19 26)" fill="#7952ca"/>
      <rect x="12" y="6" width="30" height="35" rx="5" transform="rotate(9 27 23)" fill="#b496ff" stroke="#f7f4ff" strokeWidth="2"/>
      <path d="m31 11-2 9 6 1-13 14 2-10-6-1Z" fill="#fff"/>
    </>}
  </svg>;
}

const faces = {
  start: <><path stroke="#ffead4" strokeWidth="5" strokeLinecap="round" d="M34 66V30"/>
    <path d="M36 31q9-7 18-1 8 4 15 0v21q-8 4-15 0-8-6-18 1Z" fill="#fff6d5"/>
    <path d="m46 32 3 5 6 1-4 4 1 6-6-3-5 3 1-6-4-4 6-1Z" fill="#fa804e"/></>,
  aim: <><circle cx="46" cy="50" r="20" fill="white"/><circle cx="46" cy="50" r="15" fill="#f35a6c"/>
    <circle cx="46" cy="50" r="10" fill="white"/><circle cx="46" cy="50" r="5" fill="#f35a6c"/>
    <path d="M46 50 66 30" stroke="#593671" strokeWidth="3.5" strokeLinecap="round"/>
    <path d="m57 39 1-9 10-9-1 8 8-1-9 10Z" fill="#ffd664"/></>,
  fire: <><path d="M47 22q14 8 13 23 4-2 6-8 11 30-17 34-28-3-17-30l5 7q11-7 10-26Z" fill="#ffdf64"/>
    <path d="M49 71q-18-4-5-20l2 7 6-17q17 25-3 30" fill="#fff6cf"/></>,
  book: <><path d="M25 34h46v30l-23 4-23-4Z" fill="#324699"/>
    <path d="M27 31q10-4 21 3 11-7 21-3v28q-11-3-21 5-11-8-21-5Z" fill="#fff8da"/>
    <path d="M48 34v30" stroke="#cc9d7f" strokeWidth="2"/>
    <path d="m55 30 7-2v18l-3-3-4 3Z" fill="#ff7e52"/>
    <path stroke="#e9bc93" strokeLinecap="round" strokeWidth="3" d="m32 39 10 2m-10 4 10 2m-10 4 7 1"/></>,
  repeat: <><path d="M68 49a20 20 0 1 1-7-16" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none"/>
    <path fill="#ffdc79" d="m69 23-1 20-19-4Z"/><path fill="none" d="m39 49 6 6 11-11" stroke="#ffdc79" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round"/></>,
  week: <><rect x="27" y="30" width="42" height="37" rx="7" fill="#fff8df"/>
    <path d="M27 41v-6q0-6 6-6h30q6 0 6 6v6Z" fill="#ff7a58"/><path d="M37 26v8m22-8v8" stroke="#fff1aa" strokeWidth="5" strokeLinecap="round"/>
    <path d="M42 47h12l-8 14" stroke="#5741a5" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none"/></>,
  bolt: <path d="M51 21 28 52h16l-2 23 26-34H52Z" fill="#fff1a0" stroke="#fff9b9" strokeLinejoin="round" strokeWidth="3"/>,
  gem: <><path d="M23 41 34 29h28l11 12-25 28Z" fill="#a5ffff"/><path d="m23 41 25 28-10-28 10-12H34Z" fill="#67c1ff"/>
    <path d="m73 41-25 28 10-28-10-12h14Z" fill="#47b8f0"/><path d="M38 41h20L48 29Z" fill="white"/></>,
  map: <><path d="M26 34 41 28l14 5 15-5v34l-15 6-14-5-15 5Z" fill="#fff8cb"/>
    <path d="m41 28 14 5v35l-14-5Z" fill="#ffd487"/>
    <path d="M32 59q8-17 16-5 8 8 15-8" stroke="#e97838" strokeWidth="3" fill="none" strokeDasharray="4 3"/>
    <circle cx="63" cy="42" r="5" fill="#ff775d"/></>,
  cup: <><path d="M35 34H25q0 16 15 16m20-16h11q0 16-15 16" stroke="#fff1a9" strokeWidth="4" fill="none"/>
    <path d="M32 28h32q0 27-13 28v6l9 2v4H36v-4l9-2v-6Q32 55 32 28Z" fill="#ffd05b"/>
    <path d="m48 31 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z" fill="#fff8cf"/></>,
  sun: <><circle cx="48" cy="48" r="14" fill="#fff1a1"/>
    <path d="M48 23v6m0 38v6M23 48h6m38 0h6M30 30l5 5m26 26 5 5M30 66l5-5m26-26 5-5" stroke="#fff1a1" strokeWidth="5" strokeLinecap="round"/></>,
  crown: <><path d="m25 36 13 9 10-17 10 17 13-9-6 26H31Z" fill="#ffda69"/>
    <path d="M32 62h32" stroke="#fff4b8" strokeWidth="5" strokeLinecap="round"/>
    <path d="m48 43 5 6-5 6-5-6Z" fill="#ff656c"/><g fill="#fff1a7"><circle cx="25" cy="34" r="4"/><circle cx="48" cy="27" r="4"/><circle cx="71" cy="34" r="4"/></g></>,
};

// Enamel pins alternate between three silhouettes on the learner's shelf.
const enamel = {
  start: ['#7bacee', '#3857d9', 'shield'], aim: ['#ffabb3', '#d73f64', 'round'],
  fire: ['#ffbc50', '#eb4835', 'hex'], book: ['#9e9dff', '#6741cc', 'shield'],
  repeat: ['#67e4c8', '#0b977f', 'round'], week: ['#cc98ff', '#7446d9', 'hex'],
  bolt: ['#ffcf55', '#e37921', 'shield'], gem: ['#46d4fb', '#3755d2', 'hex'],
  map: ['#88dbb0', '#13977d', 'round'], cup: ['#849afa', '#3d45ac', 'hex'],
  sun: ['#ffac59', '#e24d63', 'round'], crown: ['#cf8bff', '#6b39bb', 'shield'],
} as const;
const shapes = {
  shield: 'M48 7 83 19v27q0 28-35 43Q13 74 13 46V19Z',
  round: 'M48 10a38 38 0 1 0 .1 0Z',
  hex: 'M44 8q4-2 8 0l30 17q3 2 3 6v34q0 4-3 6L52 88q-4 2-8 0L14 71q-3-2-3-6V31q0-4 3-6Z',
};

export function Badge({ award }: { award: Achievement }) {
  const id = useId();
  const [light, dark, shape] = enamel[award.id];
  const locked = award.value < award.goal;
  return <span className="badge-art" data-locked={locked} aria-hidden="true">
    <svg viewBox="0 0 96 96" width="86" height="86">
      <defs><linearGradient id={id} x2=".25" y2="1">
        <stop stopColor={light} /><stop offset="1" stopColor={dark} />
      </linearGradient></defs>
      {shape === 'round' && <path fill={dark} d="M20 64 8 91l17-5 12 9 9-24h4l9 24 12-9 17 5-12-27Z" />}
      <path d={shapes[shape]} fill={dark} stroke={dark} strokeWidth="3" strokeLinejoin="round" transform="translate(0 3)" />
      <path d={shapes[shape]} fill={'url(#' + id + ')'} stroke={light} strokeWidth="3" strokeLinejoin="round" />
      <path d={shapes[shape]} fill="none" stroke="#fff" strokeOpacity=".65" strokeWidth="2.6" strokeLinejoin="round" transform="translate(7.2 7.2) scale(.85)" />
      {faces[award.id]}
      <path d="m18 13 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="#fffadf"/>
    </svg>
    {locked && <span><Icon name="lock" /></span>}
  </span>;
}
