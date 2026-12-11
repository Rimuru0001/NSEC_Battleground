const menu = document.querySelector('#site-menu');
const trigger = document.querySelector('[data-menu-open]');

trigger.addEventListener('click', () => {
  menu.showModal();
  trigger.setAttribute('aria-expanded', 'true');
});

menu.addEventListener('close', () => {
  trigger.setAttribute('aria-expanded', 'false');
});

menu.addEventListener('click', event => {
  if (event.target === menu || event.target.closest('a[href], [data-menu-close]')) {
    menu.close();
  }
});

window.addEventListener('hashchange', () => {
  if (menu.open) menu.close();
});

trigger.hidden = false;

export {};
