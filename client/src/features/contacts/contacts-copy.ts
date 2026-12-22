// The words of the HR contacts page, in one place so the page and its tests cannot drift apart.

export const CONTACTS_TITLE = 'HR contacts'
export const CONTACTS_DESCRIPTION = 'Emails and phone numbers from the jobs you can see.'
export const SEARCH_BY_COMPANY = 'Search by company'

export const CONTACTS_LIST_LABEL = 'Companies'
export const LOADING_CONTACTS_LABEL = 'Loading HR contacts'
export const LOAD_CONTACTS_ERROR_TITLE = "Couldn't load HR contacts"

export const NO_CONTACTS_TITLE = 'No HR contacts yet'
export const NO_CONTACTS_DESCRIPTION = 'When a job you can see lists an HR email or phone number, it appears here.'
export const NO_MATCH_TITLE = 'No companies match your search'
export const NO_MATCH_DESCRIPTION = 'Try fewer words, or check the spelling.'
export const PAGE_BEYOND_END_TITLE = 'No contacts on this page'
export const PAGE_BEYOND_END_DESCRIPTION = 'The list is shorter than this page number.'
export const FIRST_PAGE = 'Go to first page'
export const CLEAR_SEARCH = 'Clear search'

export const FROM = 'From'
export const ONLY_YOU = 'Only you'
export const moreJobs = (count: number) => `+${count} more`

export function companiesSummary(total: number, query: string): string {
  const count = `${total} ${total === 1 ? 'company' : 'companies'}`
  return query ? `${count} matching “${query}”` : count
}
