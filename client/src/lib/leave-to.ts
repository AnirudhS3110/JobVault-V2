/** Leaves the app for another address. Back does not return to the page that was left. */
export function leaveTo(url: string): void {
  window.location.replace(url)
}
