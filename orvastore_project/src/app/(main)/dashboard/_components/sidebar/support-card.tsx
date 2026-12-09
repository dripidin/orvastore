import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function SupportCard({ brandName = "متجر أورفا" }: { brandName?: string }) {
  return (
    <Card
      size="sm"
      className="overflow-hidden shadow-none group-data-[collapsible=icon]:hidden border-border/60 bg-muted/30"
    >
      <CardHeader className="min-w-0 px-4 py-3 text-start">
        <CardTitle className="truncate text-xs font-bold text-foreground">{brandName} — الإدارة</CardTitle>
        <CardDescription className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
          إدارة الطلبيات والشحن عبر 69 ولاية.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}
