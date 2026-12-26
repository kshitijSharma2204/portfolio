import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import projectsJson from '../src/data/projects.json' with { type: 'json' };
import presentationJson from '../src/data/presentation.json' with { type: 'json' };
import caseStudiesJson from '../src/data/case-studies.json' with { type: 'json' };
import trajectory from '../src/data/trajectory-00.json' with { type: 'json' };
import experienceJson from '../src/data/experience.json' with { type: 'json' };

const projects = projectsJson.projects;
const caseStudies = caseStudiesJson.caseStudies;
const pres = presentationJson.projects as Record<string, { slug: string; featuredRank?: number; displayTitle?: string; displayCategory: string }>;
const displayCats = presentationJson.displayCategories;
const nameOf = (id: string) => pres[id].displayTitle ?? projects.find((p) => p.id === id)!.title;
const slugOf = (id: string) => pres[id].slug;
const featured = projects.filter((p) => pres[p.id].featuredRank);
const total = projects.length;
const inGroup = (g: string) => projects.filter((p) => p.group === g).length;
const inCat = (key: string) => projects.filter((p) => pres[p.id].displayCategory === key).length;
const canonicalPages = ['', 'projects/', ...projects.map((p) => `projects/${slugOf(p.id)}/`), 'experience/', 'about/', 'contact/'];
// project-1 to project-3 have published case studies.
const pageTypes = ['', 'projects/', `projects/${slugOf('project-1')}/`, `projects/${slugOf('project-2')}/`, `projects/${slugOf('project-3')}/`, 'experience/', 'about/', 'contact/'];

async function noHorizontalOverflow(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, 'page must not scroll horizontally').toBeLessThanOrEqual(cw);
}

test.describe('routes', () => {
  test('every canonical page returns real HTML with HTTP 200 on direct load', async ({ request }) => {
    for (const path of canonicalPages) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(200);
      expect(await res.text(), path).toContain('<h1');
    }
  });

  test('legacy v1 routes forward to the new canonical pages', async ({ page }) => {
    await page.goto('projects/project-5');
    await page.waitForURL(`**/projects/${slugOf('project-5')}/`);
    await expect(page.locator('h1')).toHaveText(nameOf('project-5'));
    await page.goto('projects/all');
    await page.waitForURL('**/portfolio/projects/');
    await expect(page.locator('h1')).toHaveText('Projects');
  });

  test('unknown routes show a helpful 404', async ({ page }) => {
    const res = await page.goto('does-not-exist/');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toHaveText('Page not found');
    await expect(page.getByRole('link', { name: 'All projects' })).toBeVisible();
  });
});

test.describe('home', () => {
  test('identity, current role and six featured projects are visible without clicking', async ({ page }) => {
    await page.goto('');
    await expect(page).toHaveTitle('Kshitij Sharma | Robotics & Perception Software Engineer');
    await expect(page.locator('h1')).toHaveText('Kshitij Sharma');
    await expect(page.locator('.hero')).toContainText('Perception Software Engineer at Lucid Motors');
    const cards = page.locator('#projects article[data-project]');
    await expect(cards).toHaveCount(6);
    for (const p of featured) {
      const card = page.locator(`#projects article[data-project="${p.id}"]`);
      await expect(card.locator('img')).toHaveAttribute('src', /\.webp$/);
      await expect(card.getByRole('heading', { name: nameOf(p.id) })).toBeVisible();
      await expect(card).toContainText(p.mainDescr);
      await expect(card.locator(`a[href$="/projects/${slugOf(p.id)}/"]`).first()).toBeVisible();
      await expect(card.locator(`a[href="${p.link}"]`)).toBeVisible();
    }
    for (const e of experienceJson.experienceData) await expect(page.locator('#experience')).toContainText(e.role);
  });

  test('hero shows the portrait; experience cards summarize and link to the timeline', async ({ page }) => {
    await page.goto('');
    await expect(page.locator('.hero img.hero-photo')).toBeVisible();
    const cards = page.locator('#experience .exp-card');
    await expect(cards).toHaveCount(3);
    for (let i = 0; i < 3; i++) await expect(cards.nth(i).locator('.exp-summary')).not.toBeEmpty();
    await expect(cards.nth(1)).toContainText('Client: Path Robotics');
    await cards.nth(1).getByRole('link', { name: /Role details/ }).click();
    await expect(page).toHaveURL(/experience\/#kforce-inc$/);
    await expect(page.locator('#kforce-inc')).toBeInViewport();
  });

  test('legacy homepage section anchors exist', async ({ page }) => {
    await page.goto('');
    for (const id of ['bio', 'projects', 'skills', 'experience']) await expect(page.locator(`#${id}`)).toHaveCount(1);
    await expect(page.locator('#skills img')).toHaveCount(9);
  });
});

test.describe('project gallery', () => {
  test('every project is browsable; category, search, empty state and clear work with URL state', async ({ page }) => {
    await page.goto('projects/');
    const visible = page.locator('[data-gallery] article[data-project]:visible');
    await expect(visible).toHaveCount(total);

    await page.getByRole('button', { name: /^Computer Vision & Perception/ }).click();
    await expect(visible).toHaveCount(inCat('computer-vision-perception'));
    await expect(page).toHaveURL(/category=computer-vision-perception/);
    await expect(page.locator('[data-count]')).toHaveText(`Showing ${inCat('computer-vision-perception')} of ${total} projects`);

    await page.getByLabel('Search projects').fill('pytorch');
    await expect(page).toHaveURL(/q=pytorch/);
    const cvPytorch = projects.filter((p) => pres[p.id].displayCategory === 'computer-vision-perception' && JSON.stringify(p).toLowerCase().includes('pytorch'));
    await expect(visible).toHaveCount(cvPytorch.length);

    await page.getByLabel('Search projects').fill('zzzz-no-match');
    await expect(visible).toHaveCount(0);
    await expect(page.getByText('No projects match your filters.')).toBeVisible();
    await page.locator('[data-empty]').getByRole('button', { name: 'Clear filters' }).click();
    await expect(visible).toHaveCount(total);
    await expect(page).toHaveURL(/\/projects\/$/);
  });

  test('display categories show the expected counts (2/5/4/1/1)', async ({ page }) => {
    await page.goto('projects/');
    const expected: Record<string, number> = {
      'slam-state-estimation': 2, 'computer-vision-perception': 5, 'planning-control': 4, 'reinforcement-learning': 1, algorithms: 1,
    };
    for (const c of displayCats) {
      expect(inCat(c.key), c.key).toBe(expected[c.key]);
      await expect(page.locator(`[data-category-btn="${c.key}"]`)).toContainText(`${c.label} ${expected[c.key]}`);
    }
  });

  test('legacy v2.0 category links still filter by the original group', async ({ page }) => {
    for (const [key, group] of [['robotics', 'Robotics'], ['computer-vision', 'Computer Vision'], ['planning-and-control', 'Planning and Control'], ['algorithm-development', 'Algorithm Development']]) {
      await page.goto(`projects/?category=${key}`);
      await expect(page.locator('[data-gallery] article:visible'), key).toHaveCount(inGroup(group));
      await expect(page.locator('[data-count]')).toContainText(`in “${group}”`);
      await expect(page).toHaveURL(new RegExp(`category=${key}`));
    }
    await page.goto('projects/?category=not-a-category');
    await expect(page.locator('[data-gallery] article:visible')).toHaveCount(total);
  });

  test('search is case-insensitive across titles, descriptions and tags', async ({ page }) => {
    await page.goto('projects/');
    await page.getByLabel('Search projects').fill('LIDAR');
    await expect(page.locator('article[data-project="project-1"]')).toBeVisible();
    await page.getByLabel('Search projects').fill('kalman');
    await expect(page.locator('article[data-project="project-7"]')).toBeVisible();
  });

  test('filter state restores from the URL and survives back navigation', async ({ page }) => {
    await page.goto('projects/?category=planning-control&view=list');
    await expect(page.locator('[data-gallery]')).toHaveAttribute('data-view', 'list');
    await expect(page.locator('[data-gallery] article:visible')).toHaveCount(inCat('planning-control'));
    await page.locator('article[data-project="project-5"] h2 a').click();
    await expect(page.locator('h1')).toHaveText(nameOf('project-5'));
    await page.goBack();
    await expect(page).toHaveURL(/category=planning-control/);
    await expect(page.locator('[data-gallery] article:visible')).toHaveCount(inCat('planning-control'));
    await expect(page.getByRole('button', { name: 'List view' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('all cards, project-page and source links remain available', async ({ page }) => {
    await page.goto('projects/');
    await expect(page.locator('article[data-project]')).toHaveCount(total);
    for (const p of projects) {
      await expect(page.locator(`article[data-project="${p.id}"] h2 a`)).toHaveAttribute('href', `/portfolio/projects/${slugOf(p.id)}/`);
      await expect(page.locator(`article[data-project="${p.id}"] a[href="${p.link}"]`)).toBeVisible();
    }
    await expect(page.locator('.qv-btn').first()).toBeHidden();
    await page.goto('');
    await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Projects' })).toBeVisible();
  });
});

test.describe('quick view', () => {
  test('opens from the gallery, shows original content, closes with Escape and restores focus + filters', async ({ page }) => {
    await page.goto('projects/?category=robotics');
    const opener = page.locator('article[data-project="project-1"] button[data-qv-open]');
    await opener.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(nameOf('project-1'));
    await expect(dialog).toContainText(projects[0].description.slice(0, 80));
    await expect(dialog.getByRole('link', { name: 'GitHub repository' })).toHaveAttribute('href', projects[0].link);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page).toHaveURL(/category=robotics/);
  });

  test('closing Quick View stops any playing video', async ({ page }) => {
    await page.goto('projects/');
    await page.locator('article[data-project="project-1"] button[data-qv-open]').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Play demo/ }).click();
    await expect(dialog.locator('video')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('video')].filter((v) => !v.paused).length)).toBe(0);
  });

  test('opens from the homepage thumbnail and closes via the close button', async ({ page }) => {
    await page.goto('');
    await page.locator('#projects article[data-project="project-5"] .pcard-media').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close preview' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#projects article[data-project="project-5"] button[data-qv-open]')).toBeFocused();
  });
});

test.describe('page transitions', () => {
  // Records which named parts move between their old and new place on the page that was just opened.
  type Win = Window & { moved?: string[] | 'none' };
  const record = (page: Page) =>
    page.addInitScript(() => {
      addEventListener('pagereveal', (e) => {
        const w = window as Window & { moved?: string[] | 'none' };
        w.moved = undefined;
        const vt = (e as Event & { viewTransition?: { ready: Promise<void> } | null }).viewTransition;
        if (!vt) w.moved = 'none';
        vt?.ready.then(
          () => {
            w.moved = document
              .getAnimations()
              .map((a) => (a.effect as KeyframeEffect).pseudoElement?.match(/^::view-transition-group\((.+)\)$/)?.[1])
              .filter((n): n is string => Boolean(n?.startsWith('media-')));
          },
          () => (w.moved = 'none'),
        );
      });
    });
  // Chromium sometimes skips a transition when the machine is busy, so a skipped one is tried again.
  // Whatever did move is returned as is, so a wrong image still fails.
  const movedAfter = async (page: Page, setup: () => Promise<unknown>, navigate: () => Promise<unknown>) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      await setup();
      const before = page.url();
      await navigate();
      await expect(page).not.toHaveURL(before);
      await page.waitForFunction(() => (window as Win).moved !== undefined);
      const result = await page.evaluate(() => (window as Win).moved);
      if (result !== 'none') return result;
    }
    return 'none';
  };
  const slam = `media-${slugOf('project-1')}`;
  const card = (id: string) => `article[data-project="${id}"]`;

  test('image names are unique on every page, also with Quick View open', async ({ page }) => {
    const names = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('*')]
          .filter((el) => el.getClientRects().length) // only rendered elements take part
          .map((el) => getComputedStyle(el).getPropertyValue('view-transition-name'))
          .filter((n) => n && n !== 'none' && n !== 'root'), // browsers name <html> "root" themselves
      );
    for (const path of canonicalPages) {
      await page.goto(path);
      const found = await names();
      expect(new Set(found).size, path).toBe(found.length);
    }
    await page.goto('projects/');
    if (!(await page.evaluate(() => CSS.supports('view-transition-name', 'a')))) return;
    expect(await names()).toHaveLength(total + 1);
    await page.locator(`${card('project-1')} .pcard-media`).click();
    expect(await names()).toEqual([slam]);
    await page.keyboard.press('Escape');
    expect(await names()).toHaveLength(total + 1);
  });

  test.describe('in Chromium', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'cross-page transitions are checked in Chromium');

    test('only the opened project moves, from the homepage and the projects page, and back', async ({ page }) => {
      await record(page);
      for (const start of ['', 'projects/?category=slam-state-estimation']) {
        const title = page.locator(`${card('project-1')} .pcard-title a`);
        const open = async () => {
          await title.click();
          await expect(page.locator('h1')).toHaveText(nameOf('project-1'));
        };
        expect(await movedAfter(page, () => page.goto(start), open), `open from /${start}`).toEqual([slam]);
        const reopen = async () => {
          await page.goto(start);
          await open();
        };
        expect(await movedAfter(page, reopen, () => page.goBack()), `back to /${start}`).toEqual([slam]);
      }
    });

    test('Quick View image grows into the project page', async ({ page }) => {
      await record(page);
      for (const start of ['projects/', `projects/${slugOf('project-7')}/`]) {
        let id = '';
        const openPreview = async () => {
          await page.goto(start);
          const opener = page.locator('.qv-btn').first();
          id = (await opener.getAttribute('data-qv-open'))!;
          await opener.click();
        };
        const follow = () => page.getByRole('dialog').getByRole('link', { name: 'View full project' }).click();
        const result = await movedAfter(page, openPreview, follow);
        await expect(page).toHaveURL(new RegExp(`/${slugOf(id)}/$`));
        expect(result).toEqual([`media-${slugOf(id)}`]);
      }
    });

    test('nothing flies in from the hero link, the menu or a related project', async ({ page }) => {
      await record(page);
      const home = () => page.goto('');
      expect(await movedAfter(page, home, () => page.locator('.viewer-cap a').click()), 'hero link').toEqual([]);
      const project = () => page.goto(`projects/${slugOf('project-1')}/`);
      expect(await movedAfter(page, project, () => page.locator('.related .pcard-title a').first().click()), 'related').toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      const menu = async () => {
        await page.getByRole('button', { name: 'Menu' }).click();
        await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Projects' }).click();
      };
      expect(await movedAfter(page, home, menu), 'menu').toEqual([]);
    });

    test('reduced motion turns page transitions off', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await record(page);
      await page.goto('projects/');
      await page.locator(`${card('project-1')} .pcard-title a`).click();
      await expect(page.locator('h1')).toHaveText(nameOf('project-1'));
      expect(await page.evaluate(() => (window as Win).moved)).toBe('none');
    });
  });
});

test.describe('SEO and case studies', () => {
  test('branded share image on main pages; project pages keep their own; Person image is the photo', async ({ request }) => {
    const og = async (path: string) => (await (await request.get(path)).text()).match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    for (const path of ['', 'projects/', 'experience/', 'about/', 'contact/']) expect(await og(path), path).toMatch(/\/media\/og\/portfolio\.jpg$/);
    expect(await og(`projects/${slugOf('project-5')}/`)).toMatch(/\/media\/og\/project-5\.jpg$/);
    const home = await (await request.get('')).text();
    expect(home).toContain('"image":"https://kshitijsharma2204.github.io/portfolio/profile.jpg"');
    const img = await request.get('media/og/portfolio.jpg');
    expect(img.status()).toBe(200);
    expect(img.headers()['content-type']).toBe('image/jpeg');
  });

  test('only approved case studies are published', async ({ page }) => {
    for (const p of projects) {
      const approved = caseStudies.some((c) => c.projectId === p.id && c.status === 'approved');
      await page.goto(`projects/${slugOf(p.id)}/`);
      await expect(page.getByRole('heading', { name: 'Engineering case study' }), p.id).toHaveCount(approved ? 1 : 0);
      await expect(page.getByText('Draft case study')).toHaveCount(0);
    }
  });

  test('published metrics, captions and video links show on the page', async ({ page }) => {
    await page.goto(`projects/${slugOf('project-2')}/`);
    await expect(page.locator('#cs-evaluation tbody tr').first()).toContainText('Mean PSNR');
    await expect(page.locator('#cs-evaluation tbody tr').first()).toContainText('31.20');
    await expect(page.getByRole('row', { name: /SfM: mean reprojection error/ })).toContainText('0.37');
    await expect(page.locator('.facts a[href="https://github.com/kshitijSharma2204/SfM-CV"]')).toHaveCount(1);
    await page.goto(`projects/${slugOf('project-1')}/`);
    await expect(page.locator('#cs-evaluation tbody tr').nth(1)).toContainText('1.36');
    await expect(page.getByText('Sequence 00 trajectory from above: odometry, loop-closed and ground truth')).toBeVisible();
    await expect(page.locator('.facts a[href^="https://youtu.be/"]')).toHaveCount(2);
  });
});

test.describe('before/after slider', () => {
  const path = `projects/${slugOf('project-1')}/`;
  // Where the divider actually is, as a share of the frame.
  const split = (page: Page) =>
    page.locator('.ba-frame').evaluate((f) => {
      const box = f.getBoundingClientRect();
      const line = f.querySelector('.ba-line')!.getBoundingClientRect();
      return Math.round(((line.left + line.width / 2 - box.left) / box.width) * 100);
    });
  const slider = (page: Page) => page.getByRole('slider', { name: 'Compare the odometry-only and loop-closed maps' });

  const sliders = [
    { id: 'project-1', name: 'Compare the odometry-only and loop-closed maps', labels: ['Odometry only', 'Loop-closed'], width: 960 },
    { id: 'project-3', name: 'Compare the camera image and the model\'s prediction', labels: ['Camera image', 'Prediction'], width: 1242 },
  ];

  test('is only on the SLAM and segmentation pages', async ({ page }) => {
    for (const p of projects) {
      await page.goto(`projects/${slugOf(p.id)}/`);
      await expect(page.locator('.ba'), p.id).toHaveCount(sliders.some((s) => s.id === p.id) ? 1 : 0);
    }
  });

  for (const s of sliders) {
    test(`${s.id}: sits above the metrics table and starts at 50% without moving`, async ({ page }) => {
      await page.goto(`projects/${slugOf(s.id)}/`);
      await expect(page.locator('#cs-evaluation > h3 + .ba ~ .table-wrap')).toHaveCount(1);
      const range = page.getByRole('slider', { name: s.name });
      await range.scrollIntoViewIfNeeded();
      for (const label of s.labels) await expect(page.locator('.ba').getByText(label, { exact: true })).toBeVisible();
      await expect(range).toHaveValue('50');
      expect(await split(page)).toBe(50);
      await page.waitForTimeout(1500);
      await expect(range).toHaveValue('50');
      for (const img of await page.locator('.ba img').all())
        await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(s.width);
      await range.press('ArrowLeft');
      expect(await split(page)).toBe(49);
    });
  }

  test('works with the keyboard and announces both sides', async ({ page }) => {
    await page.goto(path);
    await slider(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider(page)).toHaveValue('51');
    await expect(slider(page)).toHaveAttribute('aria-valuetext', 'Odometry only 51%, Loop-closed 49%');
    expect(await split(page)).toBe(51);
    await page.keyboard.press('Home');
    expect(await split(page)).toBe(0);
    await page.keyboard.press('End');
    expect(await split(page)).toBe(100);
    await noHorizontalOverflow(page);
  });

  test('follows the mouse', async ({ page }) => {
    await page.goto(path);
    await page.locator('.ba-frame').evaluate((f) => f.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = (await page.locator('.ba-frame').boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.25, y, { steps: 5 });
    await page.mouse.up();
    expect(Math.abs((await split(page)) - 25)).toBeLessThanOrEqual(1);
  });

  test('touch: sideways drags the handle, up and down scrolls the page', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch gestures need the Chromium protocol');
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(new URL(path, test.info().project.use.baseURL).href);
    await page.locator('.ba-frame').evaluate((f) => f.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const cdp = await context.newCDPSession(page);
    const swipe = async (from: [number, number], to: [number, number]) => {
      const at = (t: number) => [{ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const box = (await page.locator('.ba-frame').boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await swipe([cx, cy], [box.x + box.width * 0.8, cy]);
    await expect.poll(async () => Math.abs((await split(page)) - 80)).toBeLessThanOrEqual(2);
    const before = await page.evaluate(() => scrollY);
    await swipe([box.x + box.width * 0.4, cy], [box.x + box.width * 0.4, cy - 200]);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
    expect(Math.abs((await split(page)) - 80)).toBeLessThanOrEqual(2);
    await context.close();
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('both images show in full, side by side or stacked on phones', async ({ page }) => {
      for (const [width, stacked] of [[1280, false], [390, true]] as const) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(path);
        await expect(page.locator('.ba-range')).toBeHidden();
        await expect(page.locator('.ba-hint')).toBeHidden();
        const [a, b] = await Promise.all(['.ba-before', '.ba-after'].map(async (s) => (await page.locator(s).boundingBox())!));
        expect(b.y >= a.y + a.height, `stacked at ${width}px`).toBe(stacked);
        if (!stacked) expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
      }
    });
  });
});

test.describe('loop closure drawing', () => {
  const toPoints = (path: number[][]) => path.map(([x, y]) => `${x},${-y}`).join(' ');
  const finished = toPoints(trajectory.loopClosed);
  const drawing = (page: Page) => page.locator('.hero [data-loop-drawing]');
  const replay = (page: Page) => page.getByRole('button', { name: /^Replay/ });
  // Notes every state the drawing goes through.
  const recordStates = (page: Page) =>
    page.addInitScript(() => {
      const states: string[] = [];
      Object.assign(window, { states });
      new MutationObserver((list) => {
        for (const m of list) states.push((m.target as HTMLElement).dataset.state!);
      }).observe(document, { subtree: true, attributeFilter: ['data-state'] });
    });
  const states = (page: Page) => page.evaluate(() => (window as Window & { states?: string[] }).states);

  test('plays once, stays on the loop-closed path, and can be replayed', async ({ page }) => {
    await recordStates(page);
    await page.goto('');
    await drawing(page).scrollIntoViewIfNeeded();
    await expect(drawing(page)).toHaveAttribute('data-state', 'playing');
    await expect(page.locator('.lc-path')).not.toHaveAttribute('points', finished);
    await expect(drawing(page)).toHaveAttribute('data-state', 'done', { timeout: 10_000 });
    await expect(page.locator('.lc-path')).toHaveAttribute('points', finished);
    await expect(page.locator('.lc-odometry')).toHaveAttribute('points', toPoints(trajectory.odometry));
    await page.waitForTimeout(1000);
    expect(await states(page)).toEqual(['playing', 'done']);
    await replay(page).focus();
    await page.keyboard.press('Enter');
    await expect(drawing(page)).toHaveAttribute('data-state', 'playing');
    await expect(drawing(page)).toHaveAttribute('data-state', 'done', { timeout: 10_000 });
    await expect(page.locator('.lc-path')).toHaveAttribute('points', finished);
  });

  test('waits until it is on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto('', { waitUntil: 'networkidle' });
    await expect(drawing(page)).not.toHaveAttribute('data-state');
    await expect(page.locator('.lc-path')).toHaveAttribute('points', finished);
    await page.locator('.viewer').scrollIntoViewIfNeeded();
    await expect(drawing(page)).toHaveAttribute('data-state', /playing|done/);
  });

  test('caption, legend and text alternative use the case study numbers', async ({ page }) => {
    const value = (kind: string) =>
      caseStudies.find((c) => c.projectId === 'project-1')!.evaluation!.find((m) => m.metric === `Trajectory error (ATE), seq 00, ${kind}`)!.value.toFixed(2);
    await page.goto('');
    await expect(page.locator('.lc-caption')).toHaveText(`Trajectory error: ${value('odometry')} m → ${value('loop-closed')} m (KITTI 00)`);
    await expect(page.locator('.lc-legend li')).toHaveText(['Odometry', 'Loop-closed']);
    await expect(page.getByRole('img', { name: new RegExp(`from ${value('odometry')} m to ${value('loop-closed')} m`) })).toBeVisible();
    await expect(page.locator(`#projects article[data-project="project-1"] .pcard-media img`)).toHaveAttribute('src', /project-1-640\.webp$/);
  });

  test('Play demo replaces the drawing with the video, also while it is playing', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('');
    await page.locator('.hero').getByRole('button', { name: /^Play demo/ }).click();
    await expect(drawing(page)).toHaveCount(0);
    const video = page.locator('.hero video');
    await expect(video).toHaveAttribute('poster', /project-1-1280\.webp$/);
    await expect(video).toHaveAttribute('aria-label', `${nameOf('project-1')} project animation`);
    await expect(video).toBeFocused();
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  });

  test('reduced motion shows the finished drawing and never plays', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await recordStates(page);
    await page.goto('');
    await drawing(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    expect(await states(page)).toEqual([]);
    await expect(page.locator('.lc-path')).toHaveAttribute('points', finished);
    await expect(replay(page)).toBeHidden();
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the finished drawing, legend and caption are in the page', async ({ page }) => {
      await page.goto('');
      await expect(page.locator('.lc-path')).toHaveAttribute('points', finished);
      await expect(page.locator('.lc-svg')).toBeVisible();
      await expect(page.locator('.lc-caption')).toBeVisible();
      await expect(page.locator('.lc-replay')).toBeHidden();
    });
  });
});

test.describe('media budget', () => {
  test('no GIF is downloaded on page load, and playing a demo uses the video derivative', async ({ page }) => {
    const gifs: string[] = [];
    page.on('request', (r) => { if (/\.gif($|\?)/i.test(r.url())) gifs.push(r.url()); });
    for (const path of ['', 'projects/', `projects/${slugOf('project-4')}/`]) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await page.mouse.wheel(0, 20000);
      await page.waitForLoadState('networkidle');
    }
    await page.goto(`projects/${slugOf('project-4')}/`);
    await page.getByRole('button', { name: /^Play demo/ }).click();
    await expect(page.locator('.detail-media video')).toHaveCount(1);
    expect(gifs).toEqual([]);
  });
});

test.describe('layout', () => {
  for (const width of [360, 390, 768, 1024, 1440]) {
    test(`no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const path of pageTypes) {
        await page.goto(path);
        await noHorizontalOverflow(page);
      }
    });
  }

  test('mobile menu opens, closes with Escape and returns focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('');
    const nav = page.getByRole('navigation', { name: 'Primary' });
    await expect(nav).toBeHidden();
    const btn = page.getByRole('button', { name: 'Menu' });
    await btn.click();
    await expect(nav).toBeVisible();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(btn).toBeFocused();
  });

  test('theme toggle switches and persists', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('');
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
  });
});

test.describe('accessibility (axe, WCAG 2.2 AA)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`no violations on any page type — ${scheme}`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'axe runs once, in Chromium');
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      for (const path of [...pageTypes, 'does-not-exist/']) {
        await page.goto(path);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(results.violations.map((v) => `${path}: ${v.id} — ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
      }
    });
  }

  test('quick view dialog has no violations', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs once, in Chromium');
    await page.goto('projects/');
    await page.locator('article[data-project="project-1"] button[data-qv-open]').click();
    const results = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
