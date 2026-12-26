// What the wallet signs to open files. The app and the server both build it, so it
// must stay free of anything that only one of them has. Format: EIP-4361.
export const signInText = ({ host, wallet, chainId, nonce, issuedAt }) =>
  `${host} wants you to sign in with your Ethereum account:
${wallet}

Sign in to TrustLC to open and add files. This costs nothing and moves no money.

URI: ${host.startsWith('localhost') ? 'http' : 'https'}://${host}
Version: 1
Chain ID: ${chainId}
Nonce: ${nonce}
Issued At: ${issuedAt}`
