// Мост между плеером и телефоном. Загружается раньше app.js.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { setup as android } from './android.js';
import { setup as ios } from './ios.js';
import { quiet } from './file.js';

// Без await: app.js рядом, он не должен начаться раньше.
if (Capacitor.getPlatform() === 'ios') ios(); else android();

// Часы и значки вверху экрана должны читаться на любой теме.
const root = document.documentElement;
const bars = () => SystemBars.setStyle({ style: root.dataset.theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(quiet);
new MutationObserver(bars).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
bars();
