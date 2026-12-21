const metadataHosts = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
  "metadata.azure.internal",
  "metadata.packet.net",
  "metadata.platformequinix.com",
])

export function isMetadataHost(name: string) {
  return metadataHosts.has(name) || name.endsWith(".metadata.google.internal")
}
