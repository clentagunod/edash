import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ directory: vi.fn(), stored: vi.fn(), same: vi.fn(), signOut: vi.fn(), store: vi.fn(), clearSession: vi.fn(), register: vi.fn() }));
// Firebase Auth and the central registry are external services; filtering and rendering use the real code.
vi.mock('../lib/firebase', () => ({ auth: { signOut: mocks.signOut } }));
vi.mock('../lib/auth', () => ({ forceLoginPageLightTheme: vi.fn() }));
vi.mock('../lib/lazy-video', () => ({ loadVideoWhenVisible: () => () => {} }));
vi.mock('../lib/tenant-session', () => ({ clearTenantSession: mocks.clearSession }));
vi.mock('../lib/school-registry', () => ({ getRegisteredSchools: mocks.directory, getStoredSchool: mocks.stored, sameSchoolRegistration: mocks.same, storeActiveSchool: mocks.store }));
vi.mock('../components/TestModeStamp', () => ({ default: () => null }));
vi.mock('../lib/school-registration-api', () => ({ schoolRegistrationApi: mocks.register }));
import SchoolSelectionPage from './SchoolSelectionPage';
import { SCHOOL_DIRECTORY_SEARCH_DELAY_MS } from '../components/SchoolDirectory';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

function directory() {
  return [
    { id: 'san-roque', enabled: true, name: 'San Roque Elementary School', nickname: 'San Roque ES', schoolType: 'ES', logoUrl: '', schoolInfo: { id: '123456', district: 'North' } },
    { id: 'bulan-nhs', enabled: true, name: 'Bulan National High School', nickname: 'Bulan NHS', schoolType: 'JHS_SHS', logoUrl: '' },
    { id: 'city-shs', enabled: true, name: 'City Senior High School', nickname: 'City SHS', schoolType: 'SHS', logoUrl: '' },
  ];
}

describe('school directory homepage', () => {
  let host: HTMLDivElement, root: Root;
  const cards = () => [...host.querySelectorAll<HTMLButtonElement>('[data-school-id]')];
  const card = (id: string) => host.querySelector<HTMLButtonElement>(`[data-school-id="${id}"]`)!;
  const filter = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.school-directory-filter')].find(button => button.textContent?.startsWith(label))!;
  const buttonNamed = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === text)!;
  async function render() { await act(async () => root.render(<SchoolSelectionPage />)); }
  async function search(value: string) {
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, SCHOOL_DIRECTORY_SEARCH_DELAY_MS + 30)); });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.directory.mockResolvedValue(directory()); mocks.stored.mockReturnValue(null); mocks.same.mockReturnValue(false);
    mocks.signOut.mockRejectedValue(new Error('Test sign-out failure'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

  it('shows the E-Dash icon in the browser tab instead of the last selected school logo', async () => {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = '/assets/schools/recent-school-logo.png';
    document.head.append(icon);
    try {
      await render();
      expect(document.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe('/assets/edash/edash.webp');
    } finally {
      icon.remove();
    }
  });

  it('shows a busy placeholder grid and no school cards while the directory loads', async () => {
    mocks.directory.mockReturnValue(new Promise(() => {}));
    await render();
    expect(host.querySelector('.school-directory')?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelectorAll('.school-card--skeleton').length).toBeGreaterThan(0);
    expect(cards()).toHaveLength(0);
  });

  it('lists every registered school alphabetically under All schools', async () => {
    await render();
    expect(cards().map(button => button.dataset.schoolId)).toEqual(['bulan-nhs', 'city-shs', 'san-roque']);
  });

  it('shows how many schools each level filter contains', async () => {
    await render();
    expect(['All schools', 'Elementary', 'Junior High', 'Senior High'].map(label => filter(label).querySelector('.school-directory-filter-count')?.textContent))
      .toEqual(['3', '1', '1', '2']);
  });

  it('shows a Grades 7–12 school under the Senior High filter', async () => {
    await render();
    await act(async () => filter('Senior High').click());
    expect(filter('Senior High').getAttribute('aria-pressed')).toBe('true');
    expect(cards().map(button => button.dataset.schoolId)).toEqual(['bulan-nhs', 'city-shs']);
  });

  it('highlights a school project name as the card title above the school name', async () => {
    mocks.directory.mockResolvedValue([{ ...directory()[0], projectName: 'Sample Learning Hub' }, ...directory().slice(1)]);
    await render();
    expect(card('san-roque').querySelector('.school-card-project')?.textContent).toBe('Sample Learning Hub');
    expect(card('san-roque').querySelector('.school-card-name--sub')?.textContent).toBe('San Roque Elementary School');
  });

  describe('pages, badges and project name meaning', () => {
    const dated = (count: number) => Array.from({ length: count }, (_, index) => ({
      id: `school-${index + 1}`, enabled: true, name: `School ${String.fromCharCode(90 - index)}`, nickname: `S${index + 1}`,
      schoolType: 'ES', logoUrl: '', registeredAt: `2025-01-${String(index + 1).padStart(2, '0')}`,
    }));
    const pageButton = (label: string) => host.querySelector<HTMLButtonElement>(`.school-directory-pagination [aria-label="${label}"]`)!;

    it('shows eight schools per page, oldest registration first, and pages through the rest', async () => {
      mocks.directory.mockResolvedValue([...dated(11)].reverse());
      await render();
      expect(cards().map(button => button.dataset.schoolId)).toEqual(dated(8).map(school => school.id));
      expect(host.querySelector('.school-directory-page-range')?.textContent).toBe('Showing 1–8 of 11');
      expect(pageButton('Previous page').disabled).toBe(true);
      await act(async () => pageButton('Next page').click());
      expect(cards().map(button => button.dataset.schoolId)).toEqual(['school-9', 'school-10', 'school-11']);
      expect(pageButton('Page 2').getAttribute('aria-current')).toBe('page');
      expect(pageButton('Next page').disabled).toBe(true);
    });

    it('returns to the first page when the search changes', async () => {
      mocks.directory.mockResolvedValue(dated(11));
      await render();
      await act(async () => pageButton('Page 2').click());
      await search('School');
      expect(pageButton('Page 1').getAttribute('aria-current')).toBe('page');
      expect(cards()).toHaveLength(8);
    });

    it('shows no page controls for eight or fewer schools', async () => {
      mocks.directory.mockResolvedValue(dated(8));
      await render();
      expect(cards()).toHaveLength(8);
      expect(host.querySelector('.school-directory-pagination')).toBeNull();
    });

    const hover = async (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    const unhover = async (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
    const tooltip = () => document.querySelector<HTMLElement>('.school-badge-tip');

    it('renders the badge tooltip outside the card, so the card cannot clip it', async () => {
      mocks.directory.mockResolvedValue([{ ...directory()[0], badges: ['pioneer'] }]);
      await render();
      expect(tooltip()).toBeNull();
      await hover(card('san-roque').querySelector('.school-badge')!);
      expect(tooltip()?.textContent).toContain('Among the first schools to use E-Dash.');
      expect(card('san-roque').contains(tooltip())).toBe(false);
      await unhover(card('san-roque').querySelector('.school-badge')!);
      expect(tooltip()).toBeNull();
    });

    it.each([
      ['left of the badge when there is room', 900, 'left', '688px', '84px'],
      ['right of the badge near the left edge of the screen', 100, 'right', '144px', '84px'],
      // On a 320px-wide phone, a 200px tooltip fits on neither side of a badge at x = 150.
      ['below the badge when neither side has room', 150, 'bottom', '66px', '144px'],
    ])('places the tooltip %s', async (_case, badgeLeft, side, left, top) => {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(64);
      if (side === 'bottom') vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(320);
      mocks.directory.mockResolvedValue([{ ...directory()[0], badges: ['pioneer'] }]);
      await render();
      const medal = card('san-roque').querySelector<HTMLElement>('.school-badge')!;
      vi.spyOn(medal, 'getBoundingClientRect').mockReturnValue({ left: badgeLeft, right: badgeLeft + 32, top: 100, bottom: 132, width: 32, height: 32, x: badgeLeft, y: 100, toJSON: () => ({}) } as DOMRect);
      await hover(medal);
      expect(tooltip()!.dataset.side).toBe(side);
      expect(tooltip()!.style.left).toBe(left);
      expect(tooltip()!.style.top).toBe(top);
      expect(tooltip()!.classList.contains('is-placed')).toBe(true);
    });

    it('shows a school’s badges with their meanings on hover and for screen readers', async () => {
      mocks.directory.mockResolvedValue([{ ...directory()[0], badges: ['top-performer', 'newcomer', 'unknown-badge'] }, ...directory().slice(1)]);
      await render();
      const medals = [...card('san-roque').querySelectorAll<HTMLElement>('.school-badge')];
      expect(medals.map(medal => medal.dataset.badge)).toEqual(['newcomer', 'top-performer']);
      await hover(medals[0]);
      expect(tooltip()?.textContent).toContain('The newest school to join E-Dash.');
      const description = document.getElementById(card('san-roque').getAttribute('aria-describedby')!)!;
      expect(description.textContent).toContain('Top Performer');
      expect(card('san-roque').contains(description)).toBe(false);
      expect(card('city-shs').hasAttribute('aria-describedby')).toBe(false);
      expect(card('city-shs').querySelector('.school-card-medals')).toBeNull();
    });

    it('shows at most three badge slots and gathers the rest under a count', async () => {
      mocks.directory.mockResolvedValue([{ ...directory()[0], badges: ['newcomer', 'pioneer', 'first-es', 'year-1', 'verified'] }]);
      await render();
      const slots = card('san-roque').querySelectorAll('.school-badge');
      expect(slots).toHaveLength(3);
      expect(card('san-roque').querySelector('.school-badge--more')?.textContent).toContain('+3');
      await hover(card('san-roque').querySelector('.school-badge--more')!);
      expect(tooltip()?.textContent).toContain('First ES');
      expect(tooltip()?.textContent).toContain('Verified');
    });

    it('on touch screens, tapping a badge shows its meaning instead of opening the school', async () => {
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query !== '(hover: hover)', addEventListener: vi.fn(), removeEventListener: vi.fn() })));
      mocks.directory.mockResolvedValue([{ ...directory()[0], badges: ['newcomer'] }]);
      await render();
      const medal = card('san-roque').querySelector<HTMLElement>('.school-badge')!;
      await act(async () => medal.click());
      expect(medal.classList.contains('is-open')).toBe(true);
      expect(tooltip()?.textContent).toContain('The newest school to join E-Dash.');
      expect(mocks.store).not.toHaveBeenCalled();
      expect(mocks.signOut).not.toHaveBeenCalled();
    });

    it('shows the project name meaning under the project name', async () => {
      mocks.directory.mockResolvedValue([{ ...directory()[0], projectName: 'E-Dash', projectNameMeaning: ' Electronic Data and Analytics Dashboard ' }]);
      await render();
      const meaning = card('san-roque').querySelector('.school-card-meaning')!;
      expect(meaning.textContent).toBe('Electronic Data and Analytics Dashboard');
      expect(meaning.previousElementSibling?.className).toBe('school-card-project');
    });
  });

  it('keeps the school name as the title when a school has no project name', async () => {
    await render();
    expect(card('city-shs').querySelector('.school-card-project')).toBeNull();
    expect(card('city-shs').querySelector('.school-card-name')?.textContent).toBe('City Senior High School');
  });

  it('finds a school by its DepEd school ID', async () => {
    await render();
    await search('123456');
    expect(cards().map(button => button.dataset.schoolId)).toEqual(['san-roque']);
  });

  it('explains an unmatched search and restores every school when cleared', async () => {
    await render();
    await search('Unregistered school');
    expect(cards()).toHaveLength(0);
    expect(host.querySelector('.school-directory-state h3')?.textContent).toBe('No schools match your search');
    await act(async () => buttonNamed('Clear search and filters').click());
    expect(cards()).toHaveLength(3);
  });

  it('offers a retry after a directory failure and lists schools once it succeeds', async () => {
    mocks.directory.mockRejectedValueOnce(new Error('Offline'));
    await render();
    expect(cards()).toHaveLength(0);
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>('#schoolRetryBtn')!.click());
    expect(cards()).toHaveLength(3);
  });

  it('explains an empty school directory and disables search', async () => {
    mocks.directory.mockResolvedValue([]);
    await render();
    expect(host.querySelector('.school-directory-state')?.textContent).toContain('No active schools');
    expect(host.querySelector<HTMLInputElement>('input[type="search"]')?.disabled).toBe(true);
  });

  it('opens the registration request dialog from the empty directory', async () => {
    mocks.directory.mockResolvedValue([]);
    const showModal = vi.fn();
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { value: showModal, configurable: true, writable: true });
    await render();
    await act(async () => host.querySelector<HTMLButtonElement>('.school-directory-state button')!.click());
    expect(showModal).toHaveBeenCalledTimes(1);
  });

  it('marks the stored school as last used when it is still registered', async () => {
    mocks.stored.mockReturnValue(directory()[0]);
    await render();
    expect(card('san-roque').textContent).toContain('Last used');
  });

  it('does not mark a stored school that is no longer registered', async () => {
    mocks.stored.mockReturnValue({ ...directory()[0], id: 'removed-school' });
    await render();
    expect(host.querySelector('.school-card-badge--recent')).toBeNull();
  });

  it('keeps the previous school and allows a retry when signing out fails', async () => {
    await render();
    await act(async () => card('city-shs').click());
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.clearSession).not.toHaveBeenCalled();
    expect(mocks.store).not.toHaveBeenCalled();
    expect(host.querySelector('#schoolPickerAlert')?.textContent).toContain('safely switch');
    expect(cards().every(button => !button.disabled)).toBe(true);
  });

  it('signs out and clears the previous session before storing a different school', async () => {
    mocks.signOut.mockResolvedValue(undefined);
    await render();
    await act(async () => card('city-shs').click());
    expect(mocks.signOut.mock.invocationCallOrder[0]).toBeLessThan(mocks.clearSession.mock.invocationCallOrder[0]);
    expect(mocks.clearSession.mock.invocationCallOrder[0]).toBeLessThan(mocks.store.mock.invocationCallOrder[0]);
    expect(mocks.store).toHaveBeenCalledWith(expect.objectContaining({ id: 'city-shs' }));
  });

  it('starts with a transparent top bar over the hero', async () => {
    await render();
    expect(host.querySelector<HTMLElement>('.school-home-topbar')?.dataset.scrolled).toBe('false');
  });

  describe('registration request dialog', () => {
    const request = { schoolName: 'Sample Elementary School', schoolId: '123456', division: 'Sample Division',
      contactName: 'Sample Contact', email: 'contact@example.com', phone: '09123456789' };
    const form = () => host.querySelector<HTMLFormElement>('#schoolRegistrationForm')!;
    const success = () => host.querySelector<HTMLElement>('#schoolRegistrationSuccess')!;
    async function openAndSubmit() {
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { value: vi.fn(), configurable: true, writable: true });
      await render();
      await act(async () => host.querySelector<HTMLButtonElement>('.school-home-topbar [data-open-registration]')!.click());
      Object.entries(request).forEach(([name, value]) => { (form().elements.namedItem(name) as HTMLInputElement).value = value; });
      await act(async () => { form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    }

    it('replaces the form with a success panel naming the email entered', async () => {
      mocks.register.mockResolvedValue({});
      await openAndSubmit();
      expect(form().hidden).toBe(true);
      expect(success().hidden).toBe(false);
      expect(success().textContent).toContain('Request sent');
      expect(success().textContent).toContain('contact@example.com');
    });

    it('tells the visitor when the request was already received', async () => {
      mocks.register.mockResolvedValue({ duplicate: true });
      await openAndSubmit();
      expect(success().textContent).toContain('Already received');
    });

    it('keeps the entered details and shows the error when sending fails', async () => {
      mocks.register.mockRejectedValue(new Error('Registration is closed today.'));
      await openAndSubmit();
      expect(form().hidden).toBe(false);
      expect(host.querySelector('#schoolRegistrationStatus')?.textContent).toBe('Registration is closed today.');
      expect((form().elements.namedItem('email') as HTMLInputElement).value).toBe(request.email);
      expect(host.querySelector<HTMLButtonElement>('#schoolRegistrationSubmit')?.disabled).toBe(false);
    });
  });

  it('clears "Opening…" when the browser restores the directory with Back after sign-in opened', async () => {
    mocks.stored.mockReturnValue(directory()[0]); mocks.same.mockReturnValue(true);
    await render();
    await act(async () => card('san-roque').click());
    expect(card('san-roque').textContent).toContain('Opening…');
    expect(card('city-shs').disabled).toBe(true);
    // Back/forward cache: the page returns with its previous React state.
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
    expect(card('san-roque').textContent).not.toContain('Opening…');
    expect(card('san-roque').textContent).toContain('Sign in');
    expect(card('city-shs').disabled).toBe(false);
    await act(async () => card('city-shs').click());
    expect(mocks.store).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'city-shs' }));
  });

  it('keeps "Opening…" on a normal page show that is not a back/forward restore', async () => {
    mocks.stored.mockReturnValue(directory()[0]); mocks.same.mockReturnValue(true);
    await render();
    await act(async () => card('san-roque').click());
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false })); });
    expect(card('san-roque').textContent).toContain('Opening…');
  });

  it('reopens the same school without signing out', async () => {
    mocks.stored.mockReturnValue(directory()[0]); mocks.same.mockReturnValue(true);
    await render();
    await act(async () => card('san-roque').click());
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.store).toHaveBeenCalledWith(expect.objectContaining({ id: 'san-roque' }));
  });
});
