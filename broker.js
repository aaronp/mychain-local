// Same-origin rendezvous only. Transfer ports, never chain data or credentials.
// The manager holds the exclusive browser storage lock.
let manager
onconnect = ({ ports: [client] }) => {
  client.onmessage = ({ data, ports }) => {
    if (data === 'register') manager = client
    else if (ports.length === 1) manager?.postMessage(data, ports)
  }
}
