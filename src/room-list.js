import { S } from './store.js';

/* Комнаты плеера. tone: оттенок и насыщенность всего приложения, пока комната включена.
   award: какая награда (S.awards) её открывает, hint: что написать, пока она закрыта. */
export const ROOMS = [
  { id: 'city', name: 'Ночной город', tone: [282, 0.9] },
  { id: 'teen', name: 'Комната из 2007', tone: [345, 1] },
  { id: 'club', name: 'Компьютерный клуб', tone: [205, 0.75] },
  { id: 'train', name: 'Поезд под дождём', tone: [245, 0.65] },
  { id: 'japan', name: 'Ночная Япония', tone: [5, 0.95] },
  { id: 'space', name: 'Космическая станция', tone: [265, 0.95] },
  { id: 'car', name: 'Ночная трасса', tone: [325, 1] },
  { id: 'home', name: 'Зимняя квартира', tone: [55, 0.7] },
  { id: 'hall', name: 'Концертный зал', tone: [300, 1], award: 'artists', hint: 'Откроется за 100 разных исполнителей' },
];
export const isOpen = (r) => !r.award || !!S.awards?.[r.award];
// Включённая комната или null. Незнакомая или закрытая не ломает плеер, а просто не показывается.
export const roomNow = () => { const r = ROOMS.find((x) => x.id === S.room); return r && isOpen(r) ? r : null; };
