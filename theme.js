// Adds a Settings button to the header: light or dark, and the size of all text.
// Choices are saved on this device and shared by every project on the same address.
const root = document.documentElement;

// The normal choice is never saved, so the page keeps following the device.
const settings = [
  { name: 'theme', title: 'Theme', normal: 'device', options: { device: 'Same as device', light: 'Light', dark: 'Dark' } },
  {
    name: 'text-size',
    title: 'Text size',
    normal: 'normal',
    options: { 'extra-small': 'Extra small', small: 'Small', normal: 'Normal', large: 'Large', 'extra-large': 'Extra large' },
  },
];

const current = ({ name, normal }) => root.getAttribute(`data-${name}`) ?? normal;

function apply({ name, normal, options }, value) {
  if (value !== normal && Object.hasOwn(options, value)) root.setAttribute(`data-${name}`, value);
  else root.removeAttribute(`data-${name}`);
}

function applySaved() {
  try {
    for (const setting of settings) apply(setting, localStorage.getItem(setting.name));
  } catch {
    // Storage is blocked: choices last until the page closes.
  }
}

function choose(setting, value) {
  apply(setting, value);
  try {
    if (value === setting.normal) localStorage.removeItem(setting.name);
    else localStorage.setItem(setting.name, value);
  } catch {
    // Storage is blocked: choices last until the page closes.
  }
}

function make(tag, properties = {}, ...children) {
  const made = Object.assign(document.createElement(tag), properties);
  made.append(...children);
  return made;
}

function choices(setting) {
  const labels = Object.entries(setting.options).map(([value, text]) => {
    const radio = make('input', { type: 'radio', name: setting.name, value, checked: value === current(setting) });
    radio.addEventListener('change', () => choose(setting, value));
    return make('label', {}, radio, text);
  });
  return make('fieldset', {}, make('legend', { textContent: setting.title }), ...labels);
}

// Runs in <head>, before anything is drawn, so a saved choice never flashes.
applySaved();

document.addEventListener('DOMContentLoaded', () => {
  const open = make('button', { type: 'button', className: 'theme', textContent: 'Settings' });
  const done = make('button', { type: 'button', className: 'button', textContent: 'Done' });
  const panel = make('div', { className: 'settings', popover: 'auto' }, ...settings.map(choices), done);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Settings');
  // The browser handles opening, Escape, clicks outside and returning the focus.
  open.popoverTargetElement = panel;
  done.popoverTargetElement = panel;
  done.popoverTargetAction = 'hide';
  document.querySelector('header').append(open, panel);

  const refresh = () => {
    applySaved();
    for (const setting of settings) panel.querySelector(`[value="${current(setting)}"]`).checked = true;
  };
  // Going back can show a page as it was left, and another tab can change a choice.
  addEventListener('pageshow', (event) => event.persisted && refresh());
  addEventListener('storage', refresh);
});
