export type SetCurrentSessionOptions = {
  transition?: "submitted-draft"
  draftOwner?: () => boolean
  keepSingleProject?: boolean
  confirmedDirectory?: boolean
  onSelected?: () => void
}
