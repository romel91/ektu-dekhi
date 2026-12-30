// Small helpers for the page.
const SVG = 'http://www.w3.org/2000/svg';
let toastTimer;

export const $ = id => document.getElementById(id);

export function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function iconButton(name, label, className) {
  const button = element('button', '', `ico ${className}`);
  button.append(icon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}

export function setPicture(node, picture) {
  node.style.backgroundImage = picture ? `url("${picture}")` : '';
  node.replaceChildren(...(picture ? [] : [icon('pc')]));
}

export function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}

export function say(text, isError = false) {
  $('msg').textContent = text;
  $('msg').className = isError ? 'bad' : '';
}

// 123456789 -> 123 456 789
export const spaced = id => id.replace(/(\d{3})(?=\d)/g, '$1 ');
// '123 456-789' -> '123456789', and '' for anything that is not a number
export const digits = text => (/^[\d\s-]*$/.test(text) ? text.replace(/\D/g, '') : '');
