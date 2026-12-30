const I = (body, fill) => ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}
    stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{body}</svg>
);
export const Play = I(<path d="M7 4.6v14.8c0 .8.9 1.3 1.6.9l11.8-7.4c.7-.4.7-1.4 0-1.8L8.6 3.700C7.9 3.3 7 3.8 7 4.600z" />, true);
export const Pause = I(<><rect x="5.5" y="4" width="4.5" height="16" rx="1.4" /><rect x="14" y="4" width="4.5" height="16" rx="1.4" /></>, true);
export const Next = I(<><path d="M4 5.600v12.800c0 .8.9 1.3 1.6.9L15.5 13c.7-.5.7-1.5 0-2L5.6 4.700C4.9 4.3 4 4.8 4 5.600z" /><rect x="17" y="4.5" width="3" height="15" rx="1.2" /></>, true);
export const Prev = I(<><path d="M20 5.600v12.800c0 .8-.9 1.3-1.6.9L8.5 13c-.7-.5-.7-1.5 0-2l9.9-6.300c.7-.4 1.6.1 1.6.9z" /><rect x="4" y="4.5" width="3" height="15" rx="1.2" /></>, true);
export const Shuffle = I(<><path d="M3 7h3.500c2 0 3.3 1 4.3 2.700l2.4 4.600C14.2 16 15.5 17 17.5 17H21" /><path d="M3 17h3.500c1.6 0 2.7-.6 3.6-1.700M13.9 8.700C14.8 7.6 15.9 7 17.5 7H21" /><path d="M18.5 4.5 21 7l-2.5 2.500M18.5 14.5 21 17l-2.5 2.5" /></>);
export const Repeat = I(<><path d="M4 11V9.500A3.5 3.5 0 0 1 7.5 6H20M20 13v1.500a3.5 3.5 0 0 1-3.5 3.500H4" /><path d="M17 3l3 3-3 3M7 15l-3 3 3 3" /></>);
export const Heart = I(<path d="M12 20s-7.5-4.6-7.5-10.200A4.3 4.3 0 0 1 12 7.200a4.3 4.3 0 0 1 7.5 2.600C19.5 15.4 12 20 12 20z" />);
export const HeartOn = I(<path d="M12 21S3.5 16 3.5 9.800A5.2 5.2 0 0 1 12 5.900a5.2 5.2 0 0 1 8.5 3.900C20.5 16 12 21 12 21z" />, true);
export const More = I(<><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></>, true);
export const Plus = I(<path d="M12 5v14M5 12h14" />);
export const Back = I(<path d="M15 5l-7 7 7 7" />);
export const Down = I(<path d="M5 9l7 7 7-7" />);
export const Up = I(<path d="M12 19V5M6 11l6-6 6 6" />);
export const Mic = I(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></>);
export const Send = I(<path d="M4 12h15M13 6l6 6-6 6" />);
export const Friends = I(<><circle cx="9" cy="8.500" r="3.500" /><path d="M2.500 19.500c.6-3.600 3-5.500 6.500-5.500s5.900 1.900 6.500 5.500M15.500 5.300a3.500 3.500 0 0 1 0 6.400M18 14.500c1.900.8 3.100 2.500 3.500 5" /></>);
export const Close = I(<path d="M6 6l12 12M18 6 6 18" />);
export const Search = I(<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.3-4.3" /></>);
export const Migrate = I(<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4" />);
export const Chain = I(<path d="m9 15 6-6m-5.8-.5 3.9-3.9a4.5 4.5 0 0 1 6.3 6.4l-3.7 3.7m-.9.8-3.9 3.9A4.5 4.5 0 0 1 4.6 13l3.7-3.7" />);
export const Queue = I(<path d="M4 6h16M4 12h16M4 18h9" />);
export const Words = I(<path d="M5 5h14v11H11l-4 3.500V16H5zM8.500 9h7M8.500 12h4.500" />);
export const Sliders = I(<path d="M6 4v7M6 15v5M12 4v2M12 10v10M18 4v10M18 18v2M3.8 13h4.400M9.8 8h4.400M15.8 16h4.4" />);
export const Listen = I(<path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14.500A1.5 1.5 0 0 1 5.5 13H7v7H5.500A1.5 1.5 0 0 1 4 18.500zM20 14.500a1.5 1.5 0 0 0-1.5-1.500H17v7h1.500a1.5 1.5 0 0 0 1.5-1.500z" />);
export const Library = I(<path d="M5 4v16M10 4v16M14.5 4.600l4.8 15" />);
export const News = I(<path d="M12 3.500l2.5 5.4 5.9.7-4.4 4 1.2 5.8-5.2-2.9-5.2 2.9 1.2-5.8-4.4-4 5.9-.7z" />);
export const Pin = I(<path d="M9 3.500h6M10 3.500v6L6.500 13v1.500h11V13L14 9.500v-6M12 14.500V21" />);
export const Gear = I(<><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.5 12H21M5.6 5.600l1.8 1.800M16.6 16.600l1.8 1.800M18.4 5.600l-1.8 1.800M7.4 16.600l-1.8 1.8" /></>);
export const Check = I(<path d="M5 12.500l4.5 4.500L19 7.5" />);
export const Download = I(<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />);
export const External = I(<path d="M13 4h7v7m0-7L10 14m0-9H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5" />);
export const Share = I(<path d="M12 15V3.500M8 7l4-4 4 4M6.5 11H5v9.500h14V11h-1.5" />);
export const Disc = I(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.2" /><path d="M12 6.500a5.500 5.500 0 0 1 5.500 5.500" /></>);
export const Quiet = I(<path d="M5 9.500h3.500L13 5.500v13l-4.500-4H5zM16.500 9.500a4 4 0 0 1 0 5" />);
export const Loud = I(<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4zM15 9.500a4 4 0 0 1 0 5M17.500 7a7.500 7.500 0 0 1 0 10" />);
export const Mute = I(<path d="M5 9.500h3.500L13 5.500v13l-4.500-4H5zM16.500 10l4 4M20.500 10l-4 4" />);
export const Clock = I(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.500 2" /></>);
export const Gramophone = I(<path d="M5 20.500h14M7 20.500v-4h10v4M9 14.500h7M15 14.500v-3.500M15 11C11 11 8 9 4.500 11.500 3 8 4.500 4.500 8 3c0 4.500 3 5.500 7 5.500zM17 18.500h3v-2" />);
export const Cassette = I(<><rect x="3" y="5.500" width="18" height="13" rx="2" /><circle cx="8.500" cy="11" r="1.700" /><circle cx="15.500" cy="11" r="1.700" /><path d="M10.200 11h3.600M7.500 18.500l1.300-3h6.400l1.300 3" /></>);
export const Pixels = I(<path d="M5 19.500h.01M5 15.500h.01M9.700 19.500h.01M9.700 15.500h.01M9.700 11.500h.01M9.700 7.500h.01M14.300 19.500h.01M14.300 15.500h.01M14.300 11.500h.01M19 19.500h.01M19 15.500h.01M19 11.500h.01M19 7.500h.01M19 3.500h.01" stroke-width="3" stroke-linecap="square" />);
export const WaveLine = I(<path d="M2.500 13h3l2-4 3 9 3.500-13 3 11 1.500-3h3" />);
export const Moon = I(<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z" />);
export const Gift = I(<path d="M4 11.500h16V20H4zM3 7.500h18v4H3zM12 7.500V20M12 7.500C10 3 5.500 3.500 7 7.500M12 7.500c2-4.500 6.500-4 5 0" />);
export const Stage = I(<path d="M4 20h16M6 20v-4h12v4M8 4l-4 9M8 4l3 9M16 4l-3 9M16 4l4 9M6.500 4h3M14.500 4h3" />);
