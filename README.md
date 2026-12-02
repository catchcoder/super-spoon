# Exercise Bike workout video launcher

## Installation

### Linux (Debian/Ubuntu)

Install Git and curl:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y curl git 
```

Install Brave from its official APT repository:

```bash
sudo curl -fsSLo /usr/share/keyrings/brave-browser-archive-keyring.gpg \
  https://brave-browser-apt-release.s3.brave.com/brave-browser-archive-keyring.gpg
sudo curl -fsSLo /etc/apt/sources.list.d/brave-browser-release.sources \
  https://brave-browser-apt-release.s3.brave.com/brave-browser.sources
sudo apt update
sudo apt install -y brave-browser
```

Install NodeJS and NPM

```bash
# Download and install fnm:
curl -o- https://fnm.vercel.app/install | bash
# In lieu of restarting the shell
export PATH="$HOME/.local/share/fnm:$PATH"
eval "$(fnm env)"
# Download and install Node.js:
fnm install --use 26
# Verify the Node.js version:
node -v # Should print "v26.14.0".
# Verify npm version:
npm -v # Should print "11.21.3".
```

### Run the app

1. Make sure [Node.js](https://nodejs.org/) and `npm` are installed.
2. In this project directory, install the project packages:

   ```bash
   npm install
   ```

3. Start the server:

   ```bash
   npm start
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.
