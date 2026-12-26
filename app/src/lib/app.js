import { createContext, useContext, useEffect, useState } from 'react'

// Shared by every screen: { account, accounts, connect, send, refresh, ... }
export const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

// Addresses inside the app live after the # so it can be hosted as plain files:
//   #/            the list (or the connect screen)
//   #/new
//   #/e/0x...     one escrow
//   #/e/0x.../scan  and  #/e/0x.../claim
const parse = () => {
  const [page = '', address = '', part = ''] = window.location.hash.replace(/^#\/?/, '').split('/')
  return { page, address, part }
}
export function useRoute() {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const onChange = () => {
      setRoute(parse())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
export const go = (path) => {
  window.location.hash = path
}
export const linkTo = (address, part = '') => `#/e/${address}${part && `/${part}`}`
