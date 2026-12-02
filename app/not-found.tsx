import Link from "next/link";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md py-12">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Page not found</CardTitle>
          <CardDescription>
            The study page you requested does not exist or has moved.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/">
              <BookOpen className="size-4" />
              Back to Library
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
