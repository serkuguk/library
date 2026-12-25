import { CommonModule } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  signal,
  computed,
  input,
  output,
  viewChild,
  afterRenderEffect
} from '@angular/core';
import { IsActiveMatchOptions, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Store } from '@ngrx/store';
import { getUser } from '@core/auth/store/user.selectors';
import {SublevelMenuComponent} from "@app/layouts";
import {ISideNavToggle} from "@layouts/components/sidenav/interfaces/side-nav-toggle.interface";
import {guestNavData, signedInNavData} from "@layouts/components/sidenav/nav-data";
import {INavbarData} from "@layouts/components/sidenav/interfaces/nav-bar-data.interface";
import {TranslatePipe} from "@ngx-translate/core";
import {Tooltip} from "@openng/optimus-ui/tooltip";

/** From this width the menu is expanded until the user chooses otherwise. */
const EXPANDED_FROM_WIDTH = 1024;

@Component({
    selector: 'app-sidenav',
    imports: [CommonModule,
        SublevelMenuComponent,
        RouterLink,
        RouterLinkActive,
        TranslatePipe,
        Tooltip,
    ],
    templateUrl: './sidenav.component.html',
    styleUrl: './sidenav.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidenavComponent implements OnInit, OnDestroy {

  public mobileOpen = input<boolean>(false);
  public signedIn = input<boolean>(false);

  public onToggleSideNav = output<ISideNavToggle>();
  public onClose = output<void>();

  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  private readonly userChoice = signal<boolean | null>(null);
  public screenWidth = signal<number>(window.innerWidth);
  /** `true` is the wide menu with labels; the shell reads it under the same name. */
  public collapsed = computed(() => this.userChoice() ?? this.screenWidth() >= EXPANDED_FROM_WIDTH);
  private readonly user = toSignal(inject(Store).select(getUser), {requireSync: true});
  public navData = computed<INavbarData[]>(() => this.signedIn() ? signedInNavData(this.user()?.role) : guestNavData);
  public multiple: boolean = false;

  public router: Router = inject(Router);

  public isMobile = computed(() => this.screenWidth() <= 768);
  public isExpanded = computed(() => this.isMobile() || this.collapsed());

  // the items of a guest are sections of one page, so the fragment tells them apart
  public activeOptions = computed<IsActiveMatchOptions>(() => ({
    paths: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
    fragment: this.signedIn() ? 'ignored' : 'exact',
  }));
  /** For an item that has pages of its own under its address. */
  public subpageOptions = computed<IsActiveMatchOptions>(() => ({...this.activeOptions(), paths: 'subset'}));

  // Floating menu
  public isSubMenuVisible = signal<boolean>(false);
  public hoveredMenuItem = signal<INavbarData | null>(null);
  public submenuPosition = signal<{ top: string; left: string }>({ top: '0px', left: '0px' });
  private hideTimeout: ReturnType<typeof setTimeout> | null = null;

  // Clicked link whose tooltip stays off until the pointer really leaves it
  public clickedLink = signal<INavbarData | null>(null);

  constructor() {
    // the page behind an open drawer is inert, so the focus moves into the drawer
    afterRenderEffect(() => {
      if (this.mobileOpen()) {
        this.closeButton()?.nativeElement.focus();
      }
    });
  }

  @HostListener('window:resize')
  public onResize(): void {
    this.screenWidth.set(window.innerWidth);
    this.emitState();
  }

  ngOnInit(): void {
    this.emitState();
  }

  ngOnDestroy(): void {
    if (this.hideTimeout) clearTimeout(this.hideTimeout);
  }

  // Floating menu
  public showSubMenu(menuItem: INavbarData, event: MouseEvent): void {
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
    }

    this.isSubMenuVisible.set(true);
    this.hoveredMenuItem.set(menuItem);

    if (this.clickedLink() !== menuItem) {
      this.clickedLink.set(null);
    }

    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    this.submenuPosition.set({
      top: `${rect.top}px`,
      left: `${rect.right + 19}px`
    });
  }

  public hideSubMenu(): void {
    this.hideTimeout = setTimeout(() => {
      this.isSubMenuVisible.set(false);
      this.hoveredMenuItem.set(null);
    }, 200);
  }

  public keepSubMenuOpen(): void {
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
    }
  }

  public toggleCollapse(): void {
    this.userChoice.set(!this.collapsed());
    this.emitState();
  }

  public closeDrawer(): void {
    this.onClose.emit();
  }

  public onNavLinkPress(item: INavbarData, event: MouseEvent): void {
    // a click made with the keyboard has no pointer over the link, so no leave would follow
    // to turn its tooltip back on
    if (event.detail > 0) {
      this.clickedLink.set(item);
    }

    this.shrinkItems(item);
    this.onNavLinkClick();
  }

  public onNavLinkClick(): void {
    if (this.isMobile()) {
      this.onClose.emit();
    }
  }

  // The route view transition fires mouseleave under a resting pointer, which is not a real leave
  public onNavLinkLeave(event: MouseEvent): void {
    const {left, right, top, bottom} = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const isStillOver = event.clientX > left && event.clientX < right
      && event.clientY > top && event.clientY < bottom;

    if (!isStillOver) {
      this.clickedLink.set(null);
    }
  }

  public getActiveClass(item: INavbarData): string {
    return item.routerLink && this.router.url.includes(item.routerLink) ? 'active' : '';
  }

  public handleClick(item: INavbarData): void {
    this.shrinkItems(item);
    item.expanded = !item.expanded;
  }

  public shrinkItems(item: INavbarData): void {
    if (!this.multiple) {
      for (const modelItem of this.navData()) {
        if (item !== modelItem && modelItem.expanded) {
          modelItem.expanded = false;
        }
      }
    }
  }

  private emitState(): void {
    this.onToggleSideNav.emit({collapsed: this.collapsed(), screenWidth: this.screenWidth()});
  }
}
