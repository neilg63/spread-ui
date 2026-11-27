/** Sign-in links: the API's own, coming back to the page the visitor is on. */

const NAMES: Record<string, string> = { github: 'GitHub', google: 'Google' }

export interface SignInLink {
  provider: string
  /** The provider as people know it: GitHub, Google. */
  name: string
  icon: string
  href: string
}

/** `returnTo` is a path on this site, such as the current route's `fullPath`. */
export function signInLinks(login: { provider: string; url: string }[] | undefined, returnTo: string): SignInLink[] {
  return (login ?? []).map(({ provider, url }) => ({
    provider,
    name: NAMES[provider] ?? provider,
    icon: provider in NAMES ? `mdi-${provider}` : 'mdi-login',
    href: `${url}${url.includes('?') ? '&' : '?'}return_to=${encodeURIComponent(returnTo)}`,
  }))
}

/** What the API's `login_error` on the way back means, in a sentence. */
export function signInProblem(reason: string): string {
  if (reason === 'access_denied') return 'Sign-in was cancelled.'
  return `Sign-in did not work (${reason.replace(/_/g, ' ')}). Try again.`
}
