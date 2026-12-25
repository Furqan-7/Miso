"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      // Above the bar with the Save button, which would sit right under it
      offset={{ bottom: 72 }}
      mobileOffset={{ bottom: 72 }}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast: "!rounded-lg !border !border-border-strong !bg-popover !text-foreground !shadow-xl !shadow-black/40 !text-[13px]",
          description: "!text-muted-foreground",
          error: "!border-destructive/40",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
