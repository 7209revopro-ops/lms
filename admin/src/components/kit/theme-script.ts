export const THEME_KEY = 'lms-admin-theme'
/** Runs before the page is drawn, so a dark screen does not flash white first. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${THEME_KEY}')==='dark')document.body.dataset.theme='dark'}catch(e){}`
