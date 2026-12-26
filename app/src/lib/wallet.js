import { ethers } from 'ethers'
import { NETWORK, TESTING } from './config'

const CHAIN_HEX = `0x${NETWORK.chainId.toString(16)}`

// Browsers can hold several wallets that fight over window.ethereum. Each one
// also announces itself by name (EIP-6963), so MetaMask is picked by name.
let metamask = null
window.addEventListener('eip6963:announceProvider', (event) => {
  if (event.detail?.info?.rdns === 'io.metamask') metamask = event.detail.provider
})
window.dispatchEvent(new Event('eip6963:requestProvider'))

export const getWallet = () => metamask ?? window.ethereum ?? null

// Reading needs no wallet: anyone can open an escrow.
export const reader = new ethers.JsonRpcProvider(NETWORK.rpcUrl, NETWORK.chainId, {
  staticNetwork: true,
  // Free public servers take only a few questions at a time.
  batchMaxCount: TESTING ? 50 : 3,
  cacheTimeout: -1,
})

export const sharedAccounts = async () => {
  const list = await getWallet().request({ method: 'eth_accounts' })
  return list.map((a) => ethers.getAddress(a))
}
export const walletChain = async () =>
  Number(await getWallet().request({ method: 'eth_chainId' }))

export async function switchNetwork() {
  const wallet = getWallet()
  try {
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: CHAIN_HEX }],
    })
  } catch (error) {
    if (error.code === 4001) throw error
    // The wallet does not know this chain yet: offer to add it.
    await wallet.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: CHAIN_HEX,
          chainName: TESTING ? 'TrustLC local test chain' : NETWORK.name,
          nativeCurrency: NETWORK.currency,
          rpcUrls: [NETWORK.rpcUrl],
          ...(NETWORK.explorer ? { blockExplorerUrls: [NETWORK.explorer] } : {}),
        },
      ],
    })
  }
}

// Opens MetaMask's own account chooser, so more roles can be connected.
export const chooseAccounts = () =>
  getWallet().request({
    method: 'wallet_requestPermissions',
    params: [{ eth_accounts: {} }],
  })

export const revoke = () =>
  getWallet()
    .request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] })
    .catch(() => {}) // older wallets cannot; the app forgets the account anyway

// Any account the wallet shares can sign, not only the one it has selected.
// That is what makes switching roles inside the app possible.
export async function signerFor(account) {
  const provider = new ethers.BrowserProvider(getWallet(), NETWORK.chainId)
  return provider.getSigner(account)
}
