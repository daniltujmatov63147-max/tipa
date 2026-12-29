// Снимок Last.fm, только число слушателей у конкретной песни. В треклистах
// используется столбец Listeners у строки песни, без счётчика всего альбома.
// Цифры относятся к паре «исполнитель + название», включая разные издания.
// Это метаданные для отбора. Все права и ссылки на файлы проверяются отдельно.
const nin = 'Nine Inch Nails';
const jo = 'Jonathan Coulton';
const live = 'https://www.last.fm/music/Nine+Inch+Nails/Banged+and+Blown+Through';
const quiet = 'https://www.last.fm/music/Nine+Inch+Nails/The+Definitive+Nin+%E2%80%93+Quiet+Tracks';
const brad = 'https://www.last.fm/music/Brad+Sucks/I+Don%27t+Know+What+I%27m+Doing';
const coulton = 'https://www.last.fm/music/Jonathan+Coulton/_/';

export const listeners = [
  [nin, 'Discipline', 487605, live],
  [nin, '1,000,000', 270160, live],
  [nin, 'Echoplex', 253122, live],
  [nin, 'Lights in the Sky', 220041, live],
  [nin, 'Letting You', 214896, live],
  [nin, 'Head Down', 213726, live],
  [nin, 'Corona Radiata', 201600, quiet],
  [nin, 'The Four of us are Dying', 196435, quiet],
  [nin, '1 Ghosts I', 161977, quiet],
  [nin, '13 Ghosts II', 159390, quiet],
  [nin, '2 Ghosts I', 124416, quiet],
  [nin, '5 Ghosts I', 118973, quiet],
  [nin, '34 Ghosts IV', 109675, quiet],
  [nin, '28 Ghosts IV', 104320, quiet],
  [jo, 'Re Your Brains', 84982, coulton+'Re%3A+Your+Brains'],
  [jo, 'I Feel Fantastic', 64435, coulton+'I+Feel+Fantastic'],
  [jo, 'Skullcrusher Mountain', 62623, coulton+'Skullcrusher+Mountain'],
  ['Brad Sucks', 'Making Me Nervous', 58264, brad],
  [jo, 'Chiron Beta Prime', 45753, 'https://www.last.fm/music/Jonathan+Coulton/Thing+a+Week+Two'],
  ['Brad Sucks', 'Bad Attraction', 28789, brad],
];
