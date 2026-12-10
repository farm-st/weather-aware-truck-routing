import { useEffect, useState } from 'react';
import { Autocomplete, Box, CircularProgress, TextField, Typography } from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { searchPlaces } from '../api/client';
import type { Place } from '../api/types';

interface Props {
  label: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  icon?: React.ReactNode;
  error?: boolean;
}

const DEBOUNCE_MS = 250;

export function PlaceAutocomplete({ label, value, onChange, icon, error }: Props) {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<{ query: string; places: Place[] }>({ query: '', places: [] });

  const query = input.trim();
  const shouldSearch = query.length >= 2 && query !== value?.label;
  const loading = shouldSearch && result.query !== query;

  // Debounced, abortable search: only the latest query's results are kept.
  useEffect(() => {
    if (!shouldSearch) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      searchPlaces(query, ctrl.signal)
        .then((places) => setResult({ query, places }))
        .catch(() => !ctrl.signal.aborted && setResult({ query, places: [] }));
    }, DEBOUNCE_MS);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [query, shouldSearch]);

  const options = result.places;

  return (
    <Autocomplete
      value={value}
      options={value && !options.some((o) => o.label === value.label) ? [value, ...options] : options}
      filterOptions={(x) => x}
      getOptionLabel={(o) => o.label}
      isOptionEqualToValue={(a, b) => a.label === b.label && a.lat === b.lat}
      onChange={(_, place) => onChange(place)}
      onInputChange={(_, text) => setInput(text)}
      loading={loading}
      noOptionsText={query.length < 2 ? 'Type a city or address' : 'No places found'}
      renderOption={({ key, ...props }, option) => (
        <Box component="li" key={key} {...props} sx={{ gap: 1, alignItems: 'flex-start !important' }}>
          <PlaceOutlinedIcon fontSize="small" sx={{ color: 'text.secondary', mt: '2px' }} />
          <Typography variant="body2">{option.label}</Typography>
        </Box>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          error={error}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              startAdornment: icon,
              endAdornment: (
                <>
                  {loading && <CircularProgress color="inherit" size={16} />}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
