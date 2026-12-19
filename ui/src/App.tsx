// The app: the providers (theme, toast, auth), the frame (Shell) and the route
// switch to the page components.

import type { ReactElement } from "react";

import { AuthProvider } from "./app/auth";
import { CollectionsProvider } from "./app/collections";
import { useRoute } from "./app/routing";
import { Shell } from "./app/Shell";
import { ThemeProvider } from "./app/theme";
import { ToastProvider } from "./app/toast";
import { CollectionPage } from "./pages/collection";
import { CookPage } from "./pages/cook";
import { EditPage } from "./pages/edit";
import { HomePage } from "./pages/home";
import { LibraryPage } from "./pages/library";
import { RecipePage } from "./pages/recipe";
import { ShoppingPage } from "./pages/shopping";

function RouteView(): ReactElement {
  const route = useRoute();
  switch (route.name) {
    case "home":
      return <HomePage />;
    case "library":
      return <LibraryPage />;
    case "recipe":
      return <RecipePage id={route.id} />;
    case "cook":
      return <CookPage id={route.id} initialServings={route.servings} />;
    case "edit":
      return <EditPage id={route.id} />;
    case "new":
      return <EditPage />;
    case "collection":
      return <CollectionPage id={route.id} />;
    case "shopping":
      return <ShoppingPage />;
  }
}

export function App(): ReactElement {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CollectionsProvider>
            <Shell>
              <RouteView />
            </Shell>
          </CollectionsProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
