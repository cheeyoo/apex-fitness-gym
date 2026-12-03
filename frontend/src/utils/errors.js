export function getError(err) {
  return (
    err?.response?.data?.message ||
    err?.message ||
    "Request failed. Please try again."
  );
}
