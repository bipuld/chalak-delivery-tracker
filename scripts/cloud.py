"""Commands for the online database, from your own computer. Start it with cloud.bat.

The connection string stays in this window: it is not shown, not saved and not sent anywhere else.
"""
import os
import re
import subprocess
import sys
from getpass import getpass
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent / "backend"
COUNTS = (
    "from core.models import Company, User, Delivery; "
    "print('Companies:', Company.objects.count()); "
    "print('Users:', User.objects.count()); "
    "print('Control panel accounts:', User.objects.filter(is_superuser=True).count()); "
    "print('Deliveries:', Delivery.objects.count())"
)
MENU = """
  1  Check the database
  2  Make a control panel account (superuser)
  3  Change someone's password
  4  Update the predictions
  5  Open a terminal for the online database
  0  Close
"""


def clean(text):
    """The connection string, without what people often copy along with it."""
    text = text.strip()
    found = re.search(r"postgres(?:ql)?://[^\s'\"]+", text)
    return found.group(0) if found else ""


def problem(url):
    if not url:
        return "That is not a connection string. It starts with postgresql://"
    if "***" in url:
        return "The password is hidden behind stars. In Neon, use the button 'Copy snippet'."
    return ""


def terminal(env):
    """A command window where `python manage.py ...` works on the online database."""
    print("""
This is your REAL online data. What you delete is gone.

  python manage.py help             all commands
  python manage.py shell            work with the data in Python
  python manage.py createsuperuser  another control panel account
  exit                              back to the menu
""")
    here = {**env, "PATH": str(Path(sys.executable).parent) + os.pathsep + env.get("PATH", ""), "PROMPT": "ONLINE $P$G", "PS1": "ONLINE> "}
    subprocess.run(["cmd", "/k"] if os.name == "nt" else ["bash", "--norc"], cwd=BACKEND, env=here)


def main():
    print("\nChalak: online database\n\nIn Neon, press Connect, then 'Copy snippet'.")
    while True:
        url = clean(getpass("Paste it here (nothing will be shown) and press Enter: "))
        wrong = problem(url)
        if not wrong:
            break
        print(wrong + "\n")
    # DEBUG stays off, so the demo data can never get into the online database.
    env = {**os.environ, "DATABASE_URL": url.replace("-pooler.", ".", 1), "DEBUG": "0", "SECRET_KEY": "only-for-this-window", "PYTHONUTF8": "1"}

    def run(*args):
        return subprocess.run([sys.executable, "manage.py", *args], cwd=BACKEND, env=env).returncode

    def check():
        code = run("shell", "-v", "0", "-c", COUNTS)
        print("\nThe database works." if code == 0 else "\nThat did not work. If a table is missing, Render has not started yet. "
              "Otherwise check the connection string and your internet.")

    check()
    while True:
        print(MENU)
        choice = input("Number: ").strip()
        if choice == "0":
            return
        if choice == "1":
            check()
        elif choice == "2":
            run("createsuperuser")
        elif choice == "3":
            phone = input("Phone number of the account: ").strip()
            if phone.isdigit():
                run("changepassword", phone)
            else:
                print("Only digits, please.")
        elif choice == "4":
            run("train_models")
        elif choice == "5":
            terminal(env)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print()
