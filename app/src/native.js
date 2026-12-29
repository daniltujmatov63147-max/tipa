// Мост между плеером и телефоном. Загружается раньше app.js.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { setup as android } from './android.js';
import { setup as ios } from './ios.js';
import { quiet } from './file.js';

// Без await: app.js рядом, он не должен начаться раньше.
const paint = Capacitor.getPlatform() === 'ios' ? ios() : android();

// Часы и значки вверху экрана должны читаться на любой теме.
const root = document.documentElement;
const bars = () => SystemBars.setStyle({ style: root.dataset.theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(quiet);
new MutationObserver(bars).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
bars();

// На телефонах со старым WebView страница не заходит под часы и нижнюю полоску. Там виден фон окна, держим его в цвет плеера (src/statusbar.js).
const tone = document.querySelector('meta[name=theme-color]');
if (paint) new MutationObserver(() => paint(tone.content)).observe(tone, { attributes: true, attributeFilter: ['content'] });
