export interface INavbarData {
  routerLink?: string
  /** A section of the page at `routerLink`. */
  fragment?: string
  /** The item stays marked on the pages under `routerLink`. */
  withSubpages?: boolean
  icon?: string
  label: string
  expanded?: boolean
  items?: INavbarData[]
  isGroupHeader?: boolean
}
