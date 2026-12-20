export type SetCurrentSessionOptions = {
  transition?: "submitted-draft"
  keepSingleProject?: boolean
  confirmedDirectory?: boolean
  onSelected?: () => void
}
