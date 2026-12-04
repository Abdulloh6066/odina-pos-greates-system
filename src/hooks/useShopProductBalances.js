import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { loadCakeBalancesWithServer } from '@/lib/cake-stock-shelf';

export default function useShopProductBalances(user, shopId) {
  const enabled = Boolean(user?.id && shopId);
  const balances = useQuery({
    queryKey: ['kassa-stock-balances', user?.id, user?.role, shopId],
    enabled,
    queryFn: () => loadCakeBalancesWithServer(base44.entities.ProductStock, shopId, 'product',
      (name, payload) => base44.functions.invoke(name, payload), { requireServer: user.role === 'manager' }),
    refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchInterval: 30_000,
  });
  const refresh = balances.refetch;
  useEffect(() => {
    if (!enabled) return;
    let timer;
    const unsubscribe = base44.entities.ProductStock.subscribe(event => {
      if (event.data?.location_id && event.data.location_id !== shopId) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void refresh(); }, 200);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [enabled, shopId, refresh]);
  return balances;
}
