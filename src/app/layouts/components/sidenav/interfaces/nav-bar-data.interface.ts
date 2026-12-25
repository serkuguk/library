export interface INavbarData {
  routerLink?: string
  /** A section of the page at `routerLink`. */
  fragment?: string
  icon?: string
  label: string
  expanded?: boolean
  items?: INavbarData[]
  isGroupHeader?: boolean
}
