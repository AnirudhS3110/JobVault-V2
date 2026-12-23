/** Every LinkedIn selector lives here, adapted from ScrollCollector's content script. */

export const FEED_CARD = '[role="listitem"][componentkey^="update-card"]'
export const FEED_CARD_LEGACY =
  '.feed-shared-update-v2, .occludable-update, [data-urn*="urn:li:activity:"], [data-urn*="urn:li:share:"], [data-urn*="urn:li:ugcPost:"]'
export const ANY_FEED_CARD = `${FEED_CARD}, ${FEED_CARD_LEGACY}`
export const FEED_TEXT = '[data-testid="expandable-text-box"]'
export const FEED_TEXT_LEGACY = '.update-components-text, .feed-shared-update-v2__commentary, .feed-shared-text'

export const AUTHOR_LABEL = '[aria-label]'
export const AUTHOR_LABEL_RE = /^(?:Hide post by|Open control menu for post by)\s+(.+?)\s*$/

export const JOBS_MODULE = '[data-testid="JobsHomeFeedModuleListCollection"]'
export const FEED_JOB_LINK = 'a[href*="/jobs/view/"]'
export const JOB_LINK = 'a[href*="/jobs/view/"], a[href*="currentJobId="]'
export const JOB_CARD_CONTAINER = '[role="listitem"], li'

export const ABOUT_JOB_HEADING = 'h2, h3, h4, [role="heading"]'
export const JOB_DESCRIPTION =
  '.jobs-description__content, .jobs-description-content__text, .jobs-box__html-content, [data-testid="jobDescription"], .jobs-description'
export const JOB_OPENED_TITLE = 'h1'
export const JOB_OPENED_COMPANY = 'a[href*="/company/"]'
export const JOB_OPENED_LOCATION = '.jobs-unified-top-card__bullet, .jobs-unified-top-card__workplace-type, .job-search-card__location'
/** Lines that are parts of the card's chrome, not title/company/location. */
export const JOB_CHROME_LINE_RE = /^(?:promoted|viewed|easy apply|with verification)\b/i

export const POST_URN_ELEMENT = '[data-urn], [data-id]'
export const PERMALINK_LINK = 'a[href*="/feed/update/"], a[href*="/posts/"]'
export const COMMENT_ID_PREFIX = 'replaceableComment_urn:li:comment:'
export const COMMENT_ID = `[id^="${COMMENT_ID_PREFIX}"]`

/** Where a post's audience mark may appear: attributes, screen-reader text and icon ids, never its own text. */
export const AUDIENCE_SIGNAL =
  '[aria-label], [title], .visually-hidden, .a11y-text, .sr-only, .screen-reader-text, svg[id]'
