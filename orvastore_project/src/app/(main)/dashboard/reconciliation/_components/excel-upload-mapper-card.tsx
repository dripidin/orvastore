"use client";

import * as React from "react";

import { AlertTriangle, CheckCircle2, DownloadCloud, FileSpreadsheet, Loader2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { FileDropzone, type UploadLaneSnapshot } from "@/components/uploads/file-dropzone";
import { unsavedAttr } from "@/lib/ui/unsaved";
import { UploadRejectedError } from "@/lib/uploads/upload-client";

interface CourierOption {
  id: string;
  name: string;
  nameAr: string;
  isExternalExcelOnly?: boolean;
}

interface CatalogPreset {
  id: string;
  name: string;
  nameAr: string;
}

export interface StagedUploadFile {
  id: string;
  uploadId: string;
  fileName: string;
  sizeBytes: number;
  courierId: string;
  courierName: string;
  customCourierName: string;
}

interface ExcelUploadMapperCardProps {
  couriers: CourierOption[];
  catalog: CatalogPreset[];
  isRunning: boolean;
  freshnessAlerts: Array<{
    courierId: string;
    courierName: string;
    autoRegistered: boolean;
    totalRows: number;
    freshness?: {
      freshnessStatus: string;
      notificationMessage: string;
    };
  }>;
  onRunExcelReconciliation: (files: StagedUploadFile[], includeStoreOnly: boolean) => Promise<void>;
  onRunApiReconciliation: (courierIds: string[], includeStoreOnly: boolean) => Promise<void>;
}

export function ExcelUploadMapperCard({
  couriers,
  catalog,
  isRunning,
  freshnessAlerts,
  onRunExcelReconciliation,
  onRunApiReconciliation,
}: ExcelUploadMapperCardProps) {
  const [lanes, setLanes] = React.useState<UploadLaneSnapshot[]>([]);
  const [courierByLane, setCourierByLane] = React.useState<
    Record<string, { courierId: string; courierName: string; customCourierName: string }>
  >({});
  const [includeStoreOnly, setIncludeStoreOnly] = React.useState(true);
  const [selectedApiCourierId, setSelectedApiCourierId] = React.useState("redex");

  const combinedOptions = React.useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const c of couriers) {
      map.set(c.id, { id: c.id, label: c.nameAr || c.name });
    }
    for (const p of catalog) {
      if (!map.has(p.id)) {
        map.set(p.id, { id: p.id, label: p.nameAr || p.name });
      }
    }
    return Array.from(map.values());
  }, [couriers, catalog]);

  const inferCourier = React.useCallback(
    (fileName: string) => {
      const lower = fileName.toLowerCase();
      return (
        combinedOptions.find((opt) => lower.includes(opt.id)) ??
        combinedOptions[0] ?? { id: "redex", label: "Redex Express" }
      );
    },
    [combinedOptions],
  );

  React.useEffect(() => {
    setCourierByLane((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const lane of lanes) {
        if (!next[lane.id]) {
          const inferred = inferCourier(lane.fileName);
          next[lane.id] = { courierId: inferred.id, courierName: inferred.label, customCourierName: "" };
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!lanes.some((lane) => lane.id === id)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [lanes, inferCourier]);

  const readyFiles = lanes
    .filter((lane) => lane.status === "done")
    .map((lane) => {
      const meta = courierByLane[lane.id] ?? {
        courierId: inferCourier(lane.fileName).id,
        courierName: inferCourier(lane.fileName).label,
        customCourierName: "",
      };
      return {
        id: lane.id,
        uploadId: lane.uploadId,
        fileName: lane.fileName,
        sizeBytes: lane.sizeBytes,
        courierId: meta.courierId,
        courierName: meta.courierId === "__new__" ? meta.customCourierName || "شركة خارجية" : meta.courierName,
        customCourierName: meta.customCourierName,
      };
    });

  const isDirty = lanes.length > 0;

  return (
    <Card className="border-primary/20" data-unsaved={unsavedAttr(isDirty)}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <FileSpreadsheet className="size-4 text-primary" />
              رفع ومقارنة ملفات Excel أو السحب عبر API Token
            </CardTitle>
            <CardDescription className="text-xs mt-1">
              ارفع ملفاً واحداً أو عدة ملفات من شركات توصيل مختلفة دفعة واحدة (حتى غير المسجلة بالمتجر)، وسيُربط كل ملف
              بشركته ويُسجّل النظام الشركة الجديدة تلقائياً ثم يفرز كل الطلبيات والتكرارات عبر الشركات.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 text-xs border rounded-lg px-2.5 py-1.5 bg-muted/20">
            <Switch id="include-store-only-switch" checked={includeStoreOnly} onCheckedChange={setIncludeStoreOnly} />
            <Label htmlFor="include-store-only-switch" className="cursor-pointer text-xs font-normal">
              شمول طلبيات المتجر غير المرفوعة للمقارنة
            </Label>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <Label className="flex items-center gap-1.5 font-bold text-xs">
              <FileSpreadsheet className="size-4 text-primary" />
              إرفاق ملفات Excel / CSV لشركات التوصيل
            </Label>
            <FileDropzone
              target="blob"
              multiple
              accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              maxBytes={10 * 1024 * 1024}
              idleTitle="اسحب ملفات Excel أو CSV وأفلتها هنا"
              idleHint="يمكنك رفع أكثر من ملف لشركات متعددة. كل ملف يتقدم وحده، وإذا انقطع الاتصال يكمل من حيث توقف."
              prepareFile={async (file) => {
                if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
                  throw new UploadRejectedError("Use an Excel or CSV file.");
                }
                return file;
              }}
              onLanesChange={setLanes}
              renderLaneExtra={(lane) => {
                const meta = courierByLane[lane.id];
                if (!meta) return null;
                return (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Select
                      value={meta.courierId}
                      onValueChange={(val) => {
                        if (!val) return;
                        const opt = combinedOptions.find((item) => item.id === val);
                        setCourierByLane((prev) => ({
                          ...prev,
                          [lane.id]: {
                            courierId: val,
                            courierName:
                              val === "__new__" ? prev[lane.id]?.customCourierName || "شركة جديدة" : opt?.label || val,
                            customCourierName: prev[lane.id]?.customCourierName || "",
                          },
                        }));
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="حدد شركة التوصيل..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__new__">+ تسجيل شركة توصيل جديدة من هذا الملف</SelectItem>
                        {combinedOptions.map((opt) => (
                          <SelectItem key={opt.id} value={opt.id}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {meta.courierId === "__new__" && (
                      <Input
                        value={meta.customCourierName}
                        onChange={(event) => {
                          const name = event.target.value;
                          setCourierByLane((prev) => ({
                            ...prev,
                            [lane.id]: {
                              ...(prev[lane.id] ?? meta),
                              customCourierName: name,
                              courierName: name,
                            },
                          }));
                        }}
                        placeholder="اكتب اسم شركة التوصيل الجديدة..."
                        className="h-8 text-xs"
                      />
                    )}
                  </div>
                );
              }}
            />
            <Button
              size="sm"
              className="w-full gap-1.5 font-bold"
              disabled={isRunning || readyFiles.length === 0}
              onClick={() => void onRunExcelReconciliation(readyFiles, includeStoreOnly)}
            >
              {isRunning ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              تشغيل الفرز والمطابقة الشاملة ({readyFiles.length} ملف)
            </Button>
          </div>

          {/* Direct Live API Pull */}
          <div className="rounded-xl border bg-muted/20 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="font-bold text-xs flex items-center gap-1.5">
                <DownloadCloud className="size-4 text-primary" />
                المطابقة المباشرة عبر API Token (بدون ملف Excel)
              </div>
              <p className="text-[11px] text-muted-foreground">
                يسحب الطلبيات مباشرة عبر API Token للشركة المحددة (أو الكل) ويقارنها فوراً بقاعدة بيانات المتجر ويلتقط أي
                طرد مرتجع يحمل معرّفات ORVA.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Select
                  value={selectedApiCourierId}
                  onValueChange={(val) => {
                    if (val) setSelectedApiCourierId(val);
                  }}
                >
                  <SelectTrigger className="h-8 w-full sm:w-56 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {couriers
                      .filter((c) => !c.isExternalExcelOnly)
                      .map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nameAr || c.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                <Button
                  variant="outline"
                  disabled={isRunning}
                  onClick={() => void onRunApiReconciliation([selectedApiCourierId], includeStoreOnly)}
                >
                  {isRunning ? (
                    <Loader2 className="size-3.5 me-1 animate-spin" />
                  ) : (
                    <DownloadCloud className="size-3.5 me-1" />
                  )}
                  سحب ومطابقة عبر API
                </Button>
              </div>
            </div>

            {freshnessAlerts.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t">
                {freshnessAlerts.map((c, idx) => (
                  <Alert
                    key={`${c.courierId}-${idx}`}
                    variant={
                      c.freshness?.freshnessStatus === "stale_warning" || c.freshness?.freshnessStatus === "duplicate"
                        ? "destructive"
                        : "default"
                    }
                    className="py-2"
                  >
                    <AlertTriangle className="size-3.5" />
                    <AlertTitle className="text-[11px] font-bold flex flex-wrap items-center gap-1.5">
                      <span>{c.courierName}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {c.totalRows} صف
                      </Badge>
                      {c.autoRegistered && (
                        <Badge className="text-[10px] bg-emerald-600 text-white">تم تسجيل الشركة تلقائياً بالنظام</Badge>
                      )}
                    </AlertTitle>
                    {c.freshness && (
                      <AlertDescription className="text-[11px] mt-0.5">
                        {c.freshness.notificationMessage}
                      </AlertDescription>
                    )}
                  </Alert>
                ))}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
