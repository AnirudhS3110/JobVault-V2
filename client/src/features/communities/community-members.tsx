import { Ellipsis } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingSkeleton } from '@/components/shared/loading-skeleton'
import { Pagination } from '@/components/shared/pagination'
import { UserAvatar } from '@/components/shared/user-avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { leaveCommunity, removeMember, setMemberRole, transferAdmin } from '@/features/communities/communities-api'
import {
  adminChanged,
  LEAVE,
  LEAVE_DESCRIPTION,
  leaveTitle,
  LEFT,
  LOAD_MEMBERS_ERROR,
  LOADING_MEMBERS,
  MAKE_ADMIN,
  MAKE_ADMIN_CONFIRM,
  MAKE_ADMIN_DESCRIPTION,
  MAKE_MEMBER,
  MAKE_MODERATOR,
  makeAdminTitle,
  memberActionsLabel,
  memberRemoved,
  MEMBERS_TITLE,
  REMOVE_MEMBER,
  REMOVE_MEMBER_CONFIRM,
  REMOVE_MEMBER_DESCRIPTION,
  removeMemberTitle,
  ROLE_LABELS,
  roleChanged,
  UNKNOWN_PERSON,
  YOU,
} from '@/features/communities/communities-copy'
import type { Community, Member } from '@/features/communities/community-schemas'
import { InviteLink } from '@/features/communities/invite-link'
import { JoinRequests } from '@/features/communities/join-requests'
import { useCommunityAction, useMembers } from '@/features/communities/use-communities'

/** What the person can do with another member: the admin everything, a moderator only remove ordinary members. */
function MemberActions({ community, member, name }: { community: Community; member: Member; name: string }) {
  const [dialog, setDialog] = useState<'admin' | 'remove' | null>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const isAdmin = community.role === 'ADMIN'
  const nextRole = member.role === 'MODERATOR' ? 'MEMBER' : 'MODERATOR'

  const changeRole = useCommunityAction(() => setMemberRole(community.id, member.id, nextRole), { success: roleChanged(name, nextRole) })
  const makeAdmin = useCommunityAction(() => transferAdmin(community.id, member.id), { success: adminChanged(name) })
  const remove = useCommunityAction(() => removeMember(community.id, member.id), { success: memberRemoved(name) })
  const close = () => setDialog(null)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={menuButtonRef} variant="ghost" size="icon-sm" aria-label={memberActionsLabel(name)}>
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          {isAdmin && (
            <>
              <DropdownMenuItem onSelect={() => changeRole.mutate()}>
                {member.role === 'MODERATOR' ? MAKE_MEMBER : MAKE_MODERATOR}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('admin')}>{MAKE_ADMIN}</DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('remove')}>
            {REMOVE_MEMBER}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={dialog === 'admin'}
        onOpenChange={close}
        title={makeAdminTitle(name)}
        description={MAKE_ADMIN_DESCRIPTION}
        confirmLabel={MAKE_ADMIN_CONFIRM}
        returnFocusRef={menuButtonRef}
        isPending={makeAdmin.isPending}
        onConfirm={() => makeAdmin.mutate(undefined, { onSuccess: close })}
      />
      <ConfirmDialog
        open={dialog === 'remove'}
        onOpenChange={close}
        title={removeMemberTitle(name)}
        description={REMOVE_MEMBER_DESCRIPTION}
        confirmLabel={REMOVE_MEMBER_CONFIRM}
        destructive
        returnFocusRef={menuButtonRef}
        isPending={remove.isPending}
        onConfirm={() => remove.mutate(undefined, { onSuccess: close })}
      />
    </>
  )
}

function LeaveButton({ community }: { community: Community }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const leave = useCommunityAction(() => leaveCommunity(community.id), { success: LEFT })
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {LEAVE}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={leaveTitle(community.name)}
        description={LEAVE_DESCRIPTION}
        confirmLabel={LEAVE}
        destructive
        isPending={leave.isPending}
        onConfirm={() => leave.mutate(undefined, { onSuccess: () => void navigate('/communities', { replace: true }) })}
      />
    </>
  )
}

function MemberRow({ community, member }: { community: Community; member: Member }) {
  const name = member.user?.name ?? UNKNOWN_PERSON
  const canManage = !member.isMe && (community.role === 'ADMIN' || (community.role === 'MODERATOR' && member.role === 'MEMBER'))
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <UserAvatar name={name} picture={member.user?.profilePicture} />
      <p className="min-w-0 flex-1 wrap-anywhere">
        {name} {member.isMe && <span className="text-muted-foreground">{YOU}</span>}
      </p>
      <Badge variant={member.role === 'MEMBER' ? 'outline' : 'secondary'}>{ROLE_LABELS[member.role]}</Badge>
      {canManage && <MemberActions community={community} member={member} name={name} />}
      {member.isMe && community.role !== 'ADMIN' && <LeaveButton community={community} />}
    </li>
  )
}

/** The members and their roles; for the admin and moderators also the invite link and the requests to join. */
export function CommunityMembers({ community }: { community: Community }) {
  const [page, setPage] = useState(1)
  const members = useMembers(community.id, page)

  return (
    <div className="flex flex-col gap-8">
      {community.role !== 'MEMBER' && (
        <>
          {community.inviteCode && <InviteLink communityId={community.id} code={community.inviteCode} />}
          <JoinRequests communityId={community.id} />
        </>
      )}
      <section aria-labelledby="community-members" className="flex flex-col gap-3">
        <h2 id="community-members" className="text-lg font-semibold">
          {MEMBERS_TITLE}
        </h2>
        {members.isError ? (
          <ErrorState error={members.error} title={LOAD_MEMBERS_ERROR} onRetry={() => void members.refetch()} isRetrying={members.isFetching} />
        ) : !members.data ? (
          <LoadingSkeleton label={LOADING_MEMBERS} count={3} />
        ) : (
          <>
            <ul aria-labelledby="community-members" className="divide-y divide-border rounded-lg border border-border bg-card">
              {members.data.members.map((member) => (
                <MemberRow key={member.id} community={community} member={member} />
              ))}
            </ul>
            <Pagination pagination={members.data.pagination} onPageChange={setPage} />
          </>
        )}
      </section>
    </div>
  )
}
