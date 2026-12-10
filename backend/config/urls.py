from django.conf import settings
from django.http import FileResponse, Http404
from django.urls import include, path, re_path


def spa_index(_request):
    """Serve the React app for client-side routes (static assets go through WhiteNoise)."""
    index = settings.FRONTEND_DIST_DIR / "index.html"
    if not index.exists():
        raise Http404("Frontend build not found. Run `npm run build` in frontend/ or use the Vite dev server.")
    return FileResponse(index.open("rb"), content_type="text/html")


urlpatterns = [
    path("api/", include("planner.urls")),
    re_path(r"^(?!api/).*$", spa_index),
]
