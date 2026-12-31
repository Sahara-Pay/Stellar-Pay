/**
 * @file useSSE.ts
 * @description Server-Sent Events hook for real-time UI updates.
 */

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export function useSSE(url?: string) {
  const queryClient = useQueryClient();
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const baseUrl =
      process.env["NEXT_PUBLIC_API_URL"] ||
      process.env["NEXT_PUBLIC_BACKEND_URL"] ||
      "http://localhost:3001";
    const SSE_URL = url || `${baseUrl}/api/events/stream`;

    const connect = () => {
      try {
        eventSourceRef.current = new EventSource(SSE_URL);

        eventSourceRef.current.onopen = () => {
          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
            reconnectTimeoutRef.current = null;
          }
        };

        eventSourceRef.current.onmessage = (event) => {
          try {
            const parsed = JSON.parse(event.data) as { type?: string } | null;
            const eventType =
              typeof parsed?.type === "string" ? parsed.type : event.type;

            if (eventType === "payout_claimed") {
              queryClient.invalidateQueries({ queryKey: ["payouts"] });
              queryClient.invalidateQueries({ queryKey: ["balance"] });
            }

            if (eventType === "funds_deposited") {
              queryClient.invalidateQueries({ queryKey: ["organizations"] });
              queryClient.invalidateQueries({ queryKey: ["organization"] });
              queryClient.invalidateQueries({ queryKey: ["funding-history"] });
              queryClient.invalidateQueries({ queryKey: ["budget"] });
            }

            if (eventType === "blockchain_event") {
              queryClient.invalidateQueries();
            }
          } catch (error) {
            console.error("Error parsing SSE event:", error);
          }
        };

        eventSourceRef.current.onerror = (error) => {
          console.error("SSE connection error:", error);

          if (reconnectTimeoutRef.current) {
            clearTimeout(reconnectTimeoutRef.current);
          }

          reconnectTimeoutRef.current = setTimeout(() => {
            connect();
          }, 5000);
        };
      } catch (error) {
        console.error("Error creating SSE connection:", error);
      }
    };

    connect();

    // Cleanup function
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
    };
  }, [queryClient, url]);

  return {
    isConnected: typeof window !== 'undefined' && typeof EventSource !== 'undefined' && eventSourceRef.current?.readyState === EventSource.OPEN,
  };
}

/**
 * Hook that combines SSE with React Query for automatic cache invalidation.
 */
export function useSSEWithSWR(sseUrl?: string) {
  return useSSE(sseUrl);
}
