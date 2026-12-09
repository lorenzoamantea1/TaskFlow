import Link from "next/link";
import { EmptyState } from "@/components/ui/States";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-screen max-w-2xl items-center px-4">
      <EmptyState
        className="w-full"
        title="Page not found"
        description="The page you are looking for does not exist or has been moved."
        action={
          <Link href="/" className="btn btn-primary">
            Back to TaskFlow
          </Link>
        }
      />
    </div>
  );
}