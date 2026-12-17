'use client'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { MyLinksForm } from './my-links-form'

/** On a pool's public page: the way back to your own entries. */
export function LostLink() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-md:h-11">Lost your link?</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Lost your link?</DialogTitle>
          <DialogDescription>
            Your entries are at a private link we emailed to you. Enter your email and we’ll send it again.
          </DialogDescription>
        </DialogHeader>
        <MyLinksForm />
      </DialogContent>
    </Dialog>
  )
}
