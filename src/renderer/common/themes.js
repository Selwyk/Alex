/*
 * Temas de color. Cada tema es un conjunto de variables CSS.
 * Los temas personalizados se guardan en los ajustes (settings.customThemes) como
 * { id, name, accent, base: 'dark' | 'light' } y se construyen a partir de una base.
 */
(function () {
  'use strict';

  const DARK = {
    bg: '#0c0c0d', surface: '#151517', surface2: '#1e1e21', surface3: '#28282c', border: '#2a2a2f',
    text: '#f5f5f2', muted: '#9c9ca3', faint: '#6a6a72', shadow: 'rgba(0,0,0,.55)',
    mascotBody: '#f3efe4', mascotLight: '#ffffff', mascotShade: '#d6cfbc',
  };
  const LIGHT = {
    bg: '#f6f4ee', surface: '#ffffff', surface2: '#efede6', surface3: '#e4e1d8', border: '#dedad0',
    text: '#1c1c20', muted: '#66666e', faint: '#9a9aa2', shadow: 'rgba(40,30,10,.22)',
    mascotBody: '#f6f2e7', mascotLight: '#ffffff', mascotShade: '#d9d1bd',
  };

  const BUILTIN = [
    { id: 'lima', name: 'Lima', base: 'dark', accent: '#c6f432' },
    { id: 'oceano', name: 'Océano', base: 'dark', accent: '#4fd1ff' },
    { id: 'atardecer', name: 'Atardecer', base: 'dark', accent: '#ff9461' },
    { id: 'lavanda', name: 'Lavanda', base: 'dark', accent: '#b9a2ff' },
    { id: 'chicle', name: 'Chicle', base: 'dark', accent: '#ff7eb9' },
    { id: 'claro', name: 'Claro', base: 'light', accent: '#5fa800' },
  ];

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return [198, 244, 50];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function readableOn(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.35 ? '#101300' : '#ffffff';
  }

  function list(custom = []) {
    return [...BUILTIN, ...(custom || []).map((t) => ({ ...t, custom: true }))];
  }

  function find(id, custom) {
    return list(custom).find((t) => t.id === id) || BUILTIN[0];
  }

  function vars(theme) {
    const base = theme.base === 'light' ? LIGHT : DARK;
    const [r, g, b] = hexToRgb(theme.accent);
    return {
      '--bg': base.bg, '--surface': base.surface, '--surface-2': base.surface2, '--surface-3': base.surface3,
      '--border': base.border, '--text': base.text, '--muted': base.muted, '--faint': base.faint, '--shadow': base.shadow,
      '--accent': theme.accent, '--accent-rgb': `${r}, ${g}, ${b}`, '--accent-text': readableOn(theme.accent),
      '--accent-soft': `rgba(${r}, ${g}, ${b}, ${theme.base === 'light' ? 0.16 : 0.14})`,
      '--mascot-body': base.mascotBody, '--mascot-light': base.mascotLight, '--mascot-shade': base.mascotShade,
    };
  }

  function apply(id, custom, target = document.documentElement) {
    const theme = find(id, custom);
    const v = vars(theme);
    Object.entries(v).forEach(([k, val]) => target.style.setProperty(k, val));
    target.dataset.base = theme.base;
    return theme;
  }

  window.AlexThemes = { BUILTIN, list, find, apply, vars };
})();
