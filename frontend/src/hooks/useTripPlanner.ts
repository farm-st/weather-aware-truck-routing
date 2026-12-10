import { useCallback, useRef, useState } from 'react';
import { fetchHeatmap, planTrip } from '../api/client';
import type { HeatmapResponse, PlanRequest, PlanResponse } from '../api/types';

interface Async<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

const idle = { data: null, loading: false, error: null };

/**
 * Plans a trip in two phases so the UI is useful as early as possible:
 * routes + checkpoint risk first, then the (larger) corridor heatmap.
 * Starting a new plan aborts any in-flight requests from the previous one.
 */
export function useTripPlanner() {
  const [plan, setPlan] = useState<Async<PlanResponse>>(idle);
  const [heatmap, setHeatmap] = useState<Async<HeatmapResponse>>(idle);
  const controller = useRef<AbortController | null>(null);

  const submit = useCallback(async (request: PlanRequest): Promise<PlanResponse | null> => {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;

    setPlan((prev) => ({ ...prev, loading: true, error: null }));
    setHeatmap(idle);
    let result: PlanResponse;
    try {
      result = await planTrip(request, ctrl.signal);
    } catch (err) {
      if (ctrl.signal.aborted) return null;
      setPlan((prev) => ({ ...prev, loading: false, error: (err as Error).message }));
      return null;
    }
    setPlan({ data: result, loading: false, error: null });

    setHeatmap({ data: null, loading: true, error: null });
    fetchHeatmap(result.routes.map((r) => r.geometry), result.request.departure, result.request.load_weight_lb, ctrl.signal)
      .then((data) => setHeatmap({ data, loading: false, error: null }))
      .catch((err: Error) => {
        if (!ctrl.signal.aborted) setHeatmap({ data: null, loading: false, error: err.message });
      });
    return result;
  }, []);

  return { plan, heatmap, submit };
}
