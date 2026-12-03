import { type PostSummary, toLocalInput } from '@cap/shared';
import Link from 'next/link';
import { postPath } from '@/lib/nav';
import { CHIP_CLASS, postTitle, SHORT_STATUS } from '@/lib/posts';
import { cn } from '@/lib/utils';

/** A post on a week or month grid: what state it is in, when, and what it is. */
export function PostChip({
  slug,
  post,
  draggable,
  onDragStart,
}: {
  slug: string;
  post: PostSummary;
  draggable?: boolean;
  onDragStart?: () => void;
}) {
  return (
    <Link
      href={postPath(slug, post.id)}
      draggable={draggable ?? false}
      onDragStart={onDragStart}
      className={cn(
        'flex min-h-11 min-w-0 flex-col justify-center gap-0.5 rounded-[10px] px-2 py-1.5 text-xs text-foreground no-underline hover:text-foreground',
        CHIP_CLASS[post.status],
        draggable && 'cursor-grab',
      )}
    >
      <span className="font-semibold">
        {SHORT_STATUS[post.status]}
        {post.scheduledAt ? ` ${toLocalInput(post.scheduledAt).slice(11)}` : ''}
      </span>
      <span className="truncate">{postTitle(post)}</span>
    </Link>
  );
}
