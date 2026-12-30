import city from './rooms/city.js';
import teen from './rooms/teen.js';
import club from './rooms/club.js';
import train from './rooms/train.js';
import japan from './rooms/japan.js';
import space from './rooms/space.js';
import car from './rooms/car.js';
import home from './rooms/home.js';
import hall from './rooms/hall.js';

/* Каждая комната: back и mid рисуются один раз, behind и near каждый кадр за дьяволёнком, front один раз и before каждый кадр перед ним.
   seat: где он сидит, guests: места друзей (сдвиг от seat и размер), sway/float: как его качает, lift: сдвиг переднего слоя. */
export const ART = { city, teen, club, train, japan, space, car, home, hall };
