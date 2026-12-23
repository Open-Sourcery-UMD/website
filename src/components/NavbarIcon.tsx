"use client";

import Link from "next/link";
import { HiOutlineUser, HiOutlineCog } from "react-icons/hi";
import { useAuth } from "@context/AuthContext";
import NavDropdown from "./NavDropdown";

/** Where someone signed out can go from the account menu */
export const ACCOUNT_ITEMS = [
  { name: "Sign Up", link: "/sign-up" },
  { name: "Log In", link: "/log-in" },
];

const ICON_CLASS = "flex items-center text-graphite-soft hover:text-graphite transition-colors";

export default function NavbarIcon() {
  const { firebaseUser, loading } = useAuth();

  if (loading) {
    return <div className="w-6 h-6" />;
  }

  if (!firebaseUser) {
    return (
      <NavDropdown label="Account options" items={ACCOUNT_ITEMS} className={ICON_CLASS}>
        <HiOutlineUser size={22} />
      </NavDropdown>
    );
  }

  return (
    <Link href="/settings" aria-label="Settings" className={ICON_CLASS}>
      <HiOutlineCog size={22} />
    </Link>
  );
}
