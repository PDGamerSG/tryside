"use client";
import dynamic from "next/dynamic";
import { useLab } from "@/lab/store";
import { Component, type ComponentProps, type ReactNode } from "react";

const Live = dynamic(() => import("./stage"), { ssr: false });

/** Shows something else when what is inside breaks, so that one file that fails to load never takes the page with it. */
export class Unless extends Component<{ broken: ReactNode; onBreak?: () => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch() { this.props.onBreak?.(); }
  render() { return this.state.broken ? this.props.broken : this.props.children; }
}

/** The 3D view. Without it the advice, the table and the photo try-on all still work. */
export function Stage({ broken, ...props }: ComponentProps<typeof Live> & { broken?: ReactNode }) {
  return <Unless broken={broken ?? null} onBreak={() => useLab.setState({ unseen: true })}><Live {...props} /></Unless>;
}
