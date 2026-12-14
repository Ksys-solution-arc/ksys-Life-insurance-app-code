# Portal pages for Kubernetes (ECR ksys-life/frontend), deployed by ksys-life-insurance-app-gitops.
# Customer and staff portals in one image; nginx-k8s.conf picks the portal from the host the
# visitor used. Runs as the non-root nginx user (uid 101) on port 8080.
FROM nginx:1.30-alpine
# Alpine security fixes published after this base image (re-applied on every build).
RUN apk upgrade --no-cache

COPY nginx-k8s.conf /etc/nginx/nginx.conf
COPY *.html *.css *.js /usr/share/nginx/html/

USER 101
EXPOSE 8080
