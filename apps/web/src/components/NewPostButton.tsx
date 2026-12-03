import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { workspacePath } from '@/lib/nav';

export function NewPostButton({ slug }: { slug: string }) {
  return (
    <Button asChild size="lg">
      <Link href={workspacePath(slug, 'new')} className="no-underline">
        <span className="text-primary-foreground">New post</span>
      </Link>
    </Button>
  );
}
