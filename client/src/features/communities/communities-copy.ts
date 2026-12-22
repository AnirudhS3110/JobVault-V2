import type { CommunityRole, SharingPolicy } from '@/features/communities/community-schemas'

// The words of the community pages, in one place so the pages and their tests cannot drift apart.

export const COMMUNITIES_TITLE = 'Communities'
export const COMMUNITIES_DESCRIPTION = 'Groups that share jobs privately. Only members see what is shared inside.'
export const COMMUNITIES_LIST_LABEL = 'Your communities'
export const LOADING_COMMUNITIES = 'Loading your communities'
export const LOAD_COMMUNITIES_ERROR = "Couldn't load your communities"
export const NO_COMMUNITIES_TITLE = 'You are not in a community yet'
export const NO_COMMUNITIES_DESCRIPTION = 'Create one for your friends or batch, or open an invite link that someone sent you.'
export const PENDING_TITLE = 'Waiting for approval'
export const WITHDRAW = 'Withdraw request'
export const withdrawLabel = (name: string) => `Withdraw request to join ${name}`
export const WITHDRAWN = 'Request withdrawn'

export const CREATE_COMMUNITY = 'Create a community'
export const CREATE = 'Create'
export const CREATING = 'Creating…'
export const CREATED = 'Community created'
export const CREATE_FAILED = "Couldn't create the community"
export const NAME_LABEL = 'Name'
export const NAME_REQUIRED = 'Give the community a name.'
export const NAME_TOO_LONG = 'Use at most 80 characters.'
export const DESCRIPTION_LABEL = 'Description'
export const DESCRIPTION_HELP = 'Optional. People see it before they ask to join.'
export const DESCRIPTION_TOO_LONG = 'Use at most 500 characters.'

export const ROLE_LABELS: Record<CommunityRole, string> = { ADMIN: 'Admin', MODERATOR: 'Moderator', MEMBER: 'Member' }
export const memberCountLabel = (count: number) => `${count} ${count === 1 ? 'member' : 'members'}`
export const pendingCountLabel = (count: number) => `${count} waiting to join`
export const NO_JOBS_YET = 'No jobs yet'
export const YESTERDAY = 'Yesterday'
export const NEW_TAG = 'New'
export const newJobsLabel = (count: number) => `${count} ${count === 1 ? 'new job' : 'new jobs'}`
export const openNavigationLabel = (count: number) => (count > 0 ? `Open navigation, ${newJobsLabel(count)} in communities` : 'Open navigation')

export const LOADING_COMMUNITY = 'Loading the community'
export const LOAD_COMMUNITY_ERROR = "Couldn't load this community"
export const NOT_AVAILABLE_TITLE = "This community isn't available"
export const NOT_AVAILABLE_DESCRIPTION = 'It may have been deleted, or you may not be a member of it.'
export const ALL_COMMUNITIES = 'All communities'
export const TABS_LABEL = 'Community sections'
export const TAB_LABELS = { jobs: 'Jobs', members: 'Members', settings: 'Settings' } as const

export const SHARE_A_JOB = 'Share a job'
export const NO_JOBS_TITLE = 'No jobs shared here yet'
export const NO_JOBS_DESCRIPTION = 'Jobs that members share with this community will appear here.'
export const REMOVE_JOB = 'Remove'
export const removeJobLabel = (title: string) => `Remove ${title} from this community`
export const removeJobTitle = (title: string) => `Remove “${title}” from this community?`
export const REMOVE_JOB_DESCRIPTION =
  'Members will no longer see it here. The job is not deleted: the person who posted it keeps it, and it stays in any other community it is shared in.'
export const REMOVE_JOB_CONFIRM = 'Remove from community'
export const JOB_REMOVED = 'Job removed from the community'

export const INVITE_TITLE = 'Invite people'
export const INVITE_DESCRIPTION = 'Anyone with this link can ask to join. You or another moderator approves each request.'
export const INVITE_LINK_LABEL = 'Invite link'
export const COPY_LINK = 'Copy link'
export const LINK_COPIED = 'Invite link copied'
export const COPY_FAILED = "Couldn't copy. Select the link and copy it yourself."
export const RESET_LINK = 'Reset link'
export const RESET_TITLE = 'Reset the invite link?'
export const RESET_DESCRIPTION = 'The current link stops working everywhere you have sent it. Requests already made stay.'
export const LINK_RESET = 'New invite link ready'

export const REQUESTS_TITLE = 'Requests to join'
export const NO_REQUESTS = 'Nobody is waiting to join.'
export const LOADING_REQUESTS = 'Loading requests'
export const LOAD_REQUESTS_ERROR = "Couldn't load the requests"
export const REQUESTS_HINT = 'You see the name and picture of their Google account. Approve only people you recognise.'
export const moreRequests = (shown: number, total: number) => `Showing the first ${shown} of ${total}.`
export const APPROVE = 'Approve'
export const DECLINE = 'Decline'
export const approveLabel = (name: string) => `Approve ${name}`
export const declineLabel = (name: string) => `Decline ${name}`
export const approved = (name: string) => `${name} is now a member`
export const DECLINED = 'Request declined'

export const MEMBERS_TITLE = 'Members'
export const LOADING_MEMBERS = 'Loading members'
export const LOAD_MEMBERS_ERROR = "Couldn't load the members"
export const UNKNOWN_PERSON = 'Unknown person'
export const YOU = '(you)'
export const memberActionsLabel = (name: string) => `Actions for ${name}`
export const MAKE_MODERATOR = 'Make moderator'
export const MAKE_MEMBER = 'Remove as moderator'
export const roleChanged = (name: string, role: CommunityRole) => `${name} is now a ${ROLE_LABELS[role].toLowerCase()}`
export const MAKE_ADMIN = 'Make admin…'
export const makeAdminTitle = (name: string) => `Hand this community to ${name}?`
export const MAKE_ADMIN_DESCRIPTION = 'They become the admin and you become a moderator. Only they can hand it back.'
export const MAKE_ADMIN_CONFIRM = 'Hand over'
export const adminChanged = (name: string) => `${name} is now the admin`
export const REMOVE_MEMBER = 'Remove from community…'
export const removeMemberTitle = (name: string) => `Remove ${name}?`
export const REMOVE_MEMBER_DESCRIPTION =
  'They lose access to the jobs shared here. Jobs they shared stay. They can ask to join again if they have the invite link.'
export const REMOVE_MEMBER_CONFIRM = 'Remove member'
export const memberRemoved = (name: string) => `${name} was removed`
export const LEAVE = 'Leave community'
export const leaveTitle = (name: string) => `Leave ${name}?`
export const LEAVE_DESCRIPTION =
  'You lose access to the jobs other people shared here. Jobs you shared stay, and your own tracker keeps its status and notes.'
export const LEFT = 'You left the community'

export const DETAILS_TITLE = 'Details'
export const SHARING_TITLE = 'Who can share jobs'
export const SHARING_OPTIONS: Record<SharingPolicy, { label: string; help: string }> = {
  EVERYONE: { label: 'Everyone', help: 'Any member can share jobs here.' },
  MODERATORS: { label: 'Only the admin and moderators', help: 'Members can still see and save every job. Jobs already shared stay.' },
}
export const SAVE_SETTINGS = 'Save changes'
export const SAVING_SETTINGS = 'Saving…'
export const SETTINGS_SAVED = 'Community updated'
export const COMMUNITY_PICTURE_TITLE = 'Community picture'
export const COMMUNITY_PICTURE_HELP = 'JPG, PNG or WebP. Cropped to a square.'
export const PICTURE_INPUT_LABEL = 'Choose a community picture'
export const ADD_PICTURE = 'Add picture'
export const CHANGE_PICTURE = 'Change picture'
export const REMOVE_PICTURE = 'Remove picture'
export const PICTURE_TYPE_ERROR = 'Choose a JPG, PNG or WebP image.'
export const PICTURE_TOO_LARGE_ERROR = 'Choose an image no larger than 10 MB.'
export const PICTURE_UNREADABLE_ERROR = "That image couldn't be read. Try another file."
export const PICTURE_UPDATED = 'Community picture updated'
export const PICTURE_REMOVED = 'Community picture removed'
export const DELETE_SECTION_TITLE = 'Delete this community'
export const DELETE_SECTION_DESCRIPTION = 'To leave without deleting it, first make another member the admin.'
export const DELETE_COMMUNITY = 'Delete community'
export const deleteTitle = (name: string) => `Delete ${name}?`
export const DELETE_DESCRIPTION =
  "Everyone loses access. Jobs shared only here become private to the people who posted them. This can't be undone."
export const DELETED = 'Community deleted'

export const LOADING_INVITE = 'Loading the invitation'
export const LOAD_INVITE_ERROR = "Couldn't load this invitation"
export const INVITE_INVALID_TITLE = "This invite link doesn't work"
export const INVITE_INVALID_DESCRIPTION = 'It may have been reset or copied incompletely. Ask the person who sent it for a new one.'
export const inviteHeading = (name: string) => `Join ${name}`
export const ASK_TO_JOIN = 'Ask to join'
export const ASKING = 'Sending…'
export const ASK_NOTE = 'The admin or a moderator approves each request. They will see your name and profile picture.'
export const REQUEST_SENT = 'Your request is waiting for approval. The community appears in your list once you are in.'
export const ALREADY_MEMBER = 'You are a member of this community.'
export const OPEN_COMMUNITY = 'Open the community'
export const GO_TO_COMMUNITIES = 'Go to your communities'

export const ACTION_FAILED = "That didn't work"
