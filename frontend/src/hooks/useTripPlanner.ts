import { useCallback, useRef, useState } from 'react';
import { fetchHeatmap, planTrip } from '../api/client';
import type { HeatmapResponse, PlanRequest, PlanResponse } from '../api/types';

interface Async<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

const idle = { data: null, loading: false, error: null };

/** Upper bounds so the UI never spins forever if an upstream provider stalls. */
const PLAN_TIMEOUT_MS = 90_000;
const HEATMAP_TIMEOUT_MS = 75_000;

class TimeoutAbort extends Error {}

/** Abort `ctrl` after `ms`, tagging the reason so it can be told apart from a user cancel. */
function withTimeout<T>(promise: Promise<T>, ctrl: AbortController, ms: number): Promise<T> {
  const timer = window.setTimeout(() => ctrl.abort(new TimeoutAbort()), ms);
  return promise.finally(() => window.clearTimeout(timer));
}

/**
 * Plans a trip in two phases so the UI is useful as early as possible:
 * routes + checkpoint risk first, then the (larger) corridor heatmap.
 * Starting a new plan, cancelling or resetting aborts in-flight requests.
 */
export function useTripPlanner() {
  const [plan, setPlan] = useState<Async<PlanResponse>>(idle);
  const [heatmap, setHeatmap] = useState<Async<HeatmapResponse>>(idle);
  const controller = useRef<AbortController | null>(null);

  const abortInFlight = () => {
    controller.current?.abort();
    controller.current = null;
  };

  const submit = useCallback(async (request: PlanRequest): Promise<PlanResponse | null> => {
    abortInFlight();
    const ctrl = new AbortController();
    controller.current = ctrl;

    setPlan((prev) => ({ ...prev, loading: true, error: null }));
    setHeatmap(idle);
    let result: PlanResponse;
    try {
      result = await withTimeout(planTrip(request, ctrl.signal), ctrl, PLAN_TIMEOUT_MS);
    } catch (err) {
      if (ctrl.signal.reason instanceof TimeoutAbort) {
        setPlan((prev) => ({ ...prev, loading: false, error: 'The routing or weather service took too long to respond. Please try again.' }));
      } else if (!ctrl.signal.aborted) {
        setPlan((prev) => ({ ...prev, loading: false, error: (err as Error).message }));
      }
      return null;
    }
    setPlan({ data: result, loading: false, error: null });

    const heatCtrl = new AbortController();
    ctrl.signal.addEventListener('abort', () => heatCtrl.abort(), { once: true });
    setHeatmap({ data: null, loading: true, error: null });
    withTimeout(
      fetchHeatmap(result.routes.map((r) => r.geometry), result.request.departure, result.request.load_weight_lb, heatCtrl.signal),
      heatCtrl,
      HEATMAP_TIMEOUT_MS,
    )
      .then((data) => setHeatmap({ data, loading: false, error: null }))
      .catch((err: Error) => {
        if (heatCtrl.signal.reason instanceof TimeoutAbort) setHeatmap({ data: null, loading: false, error: 'timed out' });
        else if (!heatCtrl.signal.aborted) setHeatmap({ data: null, loading: false, error: err.message });
      });
    return result;
  }, []);

  /** Stop the running plan but keep any previous results on screen. */
  const cancel = useCallback(() => {
    abortInFlight();
    setPlan((prev) => ({ ...prev, loading: false, error: null }));
    setHeatmap((prev) => ({ ...prev, loading: false }));
  }, []);

  /** Abort everything and return to the empty state. */
  const reset = useCallback(() => {
    abortInFlight();
    setPlan(idle);
    setHeatmap(idle);
  }, []);

  return { plan, heatmap, submit, cancel, reset };
}
