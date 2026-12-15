import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast rounded-[12px] border border-white/10 bg-[#161618] text-[#E5E5E5] shadow-[0_16px_40px_rgba(0,0,0,0.55)]",
          description: "group-[.toast]:text-[#A1A1AA]",
          actionButton:
            "group-[.toast]:rounded-[8px] group-[.toast]:bg-white group-[.toast]:px-2.5 group-[.toast]:font-medium group-[.toast]:text-black",
          cancelButton:
            "group-[.toast]:rounded-[8px] group-[.toast]:border group-[.toast]:border-white/15 group-[.toast]:bg-transparent group-[.toast]:text-[#A1A1AA]",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
