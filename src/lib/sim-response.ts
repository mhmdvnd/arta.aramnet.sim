import { NextResponse } from 'next/server';
import { toView } from './store';

/** Control-API answer: the new state, or `{ error }` with 400. */
export function simResult(error: string | null = null): NextResponse {
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json(toView());
}
