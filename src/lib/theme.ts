// NEURON's two looks, Cyan and Laal, chosen in Settings. This computer keeps the choice in
// NEURON's own profile (localStorage). styles.css holds both sets of colours and
// <html data-theme> picks one; the orb and the background, which draw their own colours, read
// them again on the 'neuron-theme' event.

export type Theme='cyan'|'laal'
export const THEMES:Theme[]=['cyan','laal']
const KEY='neuron.theme'

export const savedTheme=():Theme=>localStorage.getItem(KEY)==='laal'?'laal':'cyan'

export function applyTheme(theme:Theme){
  document.documentElement.dataset.theme=theme
  localStorage.setItem(KEY,theme)
  dispatchEvent(new Event('neuron-theme'))
  window.neuron?.themeChanged(theme)
}

// A colour of the current theme, as styles.css writes it ("#38D5F0", "rgba(...)").
export const themeColour=(name:string)=>getComputedStyle(document.documentElement).getPropertyValue(name).trim()
