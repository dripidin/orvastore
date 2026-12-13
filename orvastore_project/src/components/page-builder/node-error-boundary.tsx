"use client";

import React from "react";

import { AlertTriangle, RotateCcw } from "lucide-react";

interface NodeErrorBoundaryProps {
  nodeId: string;
  label?: string;
  children: React.ReactNode;
}

interface NodeErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Isolates rendering errors around individual sections or blocks so one broken node
 * never crashes the entire page builder canvas.
 */
export class NodeErrorBoundary extends React.Component<NodeErrorBoundaryProps, NodeErrorBoundaryState> {
  constructor(props: NodeErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): NodeErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "خطأ غير متوقع أثناء عرض العنصر",
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          data-error-boundary-node={this.props.nodeId}
          className="flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-destructive text-xs"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <div className="min-w-0">
              <div className="font-bold">
                تعذر عرض العنصر {this.props.label ? `(${this.props.label})` : ""} — تم عزله لحماية المحرر
              </div>
              <div className="truncate font-mono text-[10px] opacity-80">{this.state.message}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/30 px-2 py-1 font-medium text-[10px] hover:bg-destructive/10"
          >
            <RotateCcw className="size-3" />
            <span>إعادة المحاولة</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
