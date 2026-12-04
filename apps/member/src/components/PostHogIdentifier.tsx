'use client'

import { useEffect, useRef } from 'react'
import posthog from 'posthog-js'
import { isPostHogEnabled } from '@/lib/posthog'

interface PostHogMemberIdentity {
  id: string
  username: string
  name: string
  status: string
}

export function PostHogIdentifier({ member }: { member: PostHogMemberIdentity | null }) {
  const identifiedIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!isPostHogEnabled()) return

    if (member) {
      posthog.identify(member.id, {
        username: member.username,
        name: member.name,
        member_status: member.status,
      })
      identifiedIdRef.current = member.id
    } else if (identifiedIdRef.current !== null) {
      posthog.reset()
      identifiedIdRef.current = null
    }
  }, [member])

  return null
}

